import urlConfig from "../../env/url-config-by-mp";

const ERROR_DEFAULT = "网络请求异常";
const ERROR_LOGIN_TITLE = "登录提示";
const ERROR_LOGIN_MSG = "您的登录已失效，请重新登录";

const LOCALSTORAGE_TOKEN_KEY = "token";

// --- 0. (Type Definitions) ---
interface IUIHandler {
  showLoading: (title?: string) => void;
  hideLoading: () => void;
  showToast: (title: string) => void;
  showModal: (
    options: WechatMiniprogram.ShowModalOption
  ) => Promise<WechatMiniprogram.ShowModalSuccessCallbackResult>;
}

interface IHttpRequestConfig {
  baseUrl: string;
  ui?: Partial<IUIHandler>;
}

interface IRequestOption extends Partial<WechatMiniprogram.RequestOption> {
  url: string;
  showLoading?: boolean;
}

type IInternalRequestConfig = Required<Pick<IRequestOption, "showLoading">> &
  WechatMiniprogram.RequestOption;

interface IServerResponse<T = any> {
  code: number;
  msg: string;
  data: T;
}

interface IWxSuccessResult<T = any>
  extends WechatMiniprogram.RequestSuccessCallbackResult<IServerResponse<T>> {
  config: IInternalRequestConfig;
}

// --- 1. UI handler ---

const defaultUIHandler: IUIHandler = {
  showLoading: (title = "加载中...") => wx.showLoading({ title, mask: true }),
  hideLoading: () => wx.hideLoading(),
  showToast: (title) => wx.showToast({ title, icon: "none", duration: 2000 }),
  showModal: (options) => wx.showModal(options),
};

// --- 2. Error handler ---

class RequestError extends Error {
  public readonly code: number;
  public readonly data: any;

  constructor(message: string, code = -1, data: any = null) {
    super(message);
    this.name = "RequestError";
    this.code = code;
    this.data = data;
  }
}

// --- 3. Core request Class ---

class HttpRequest {
  public baseUrl: string;
  public ui: IUIHandler;

  private requestInterceptors: ((
    config: IInternalRequestConfig
  ) => IInternalRequestConfig | Promise<IInternalRequestConfig>)[] = [];
  private responseInterceptors: ((response: IWxSuccessResult<any>) => any)[] =
    [];
  private errorInterceptors: ((error: any) => any)[] = [];

  constructor(config: IHttpRequestConfig) {
    this.baseUrl = config.baseUrl || "";
    this.ui = { ...defaultUIHandler, ...config.ui };
  }

  public useRequestInterceptor(
    fulfilled: (
      config: IInternalRequestConfig
    ) => IInternalRequestConfig | Promise<IInternalRequestConfig>
  ): void {
    this.requestInterceptors.push(fulfilled);
  }

  public useResponseInterceptor(
    fulfilled: (response: IWxSuccessResult<any>) => any,
    rejected?: (error: any) => any
  ): void {
    this.responseInterceptors.push(fulfilled);
    if (rejected) {
      this.errorInterceptors.push(rejected);
    }
  }

  /**
   * @param options 请求配置
   * @returns Promise<T>
   */
  public request<T = any>(options: IRequestOption): Promise<T> {
    const config: IInternalRequestConfig = {
      method: "GET",
      showLoading: true,
      ...options,
      url: this.baseUrl + options.url,
    };

    let promise: Promise<IInternalRequestConfig> = Promise.resolve(config);

    this.requestInterceptors.forEach((interceptor) => {
      promise = promise.then(interceptor);
    });

    return promise.then((finalConfig) => {
      return new Promise<T>((resolve, reject) => {
        if (finalConfig.showLoading) {
          this.ui.showLoading();
        }

        wx.request<IServerResponse<T>>({
          ...finalConfig,
          success: (res) => {
            const response: IWxSuccessResult<T> = {
              ...res,
              config: finalConfig,
            };
            try {
              const result = this.responseInterceptors.reduce(
                (acc, interceptor) => interceptor(acc),
                response
              );
              resolve(result as T);
            } catch (error) {
              this._handleError(error, reject);
            }
          },
          fail: (err) => {
            const error = new RequestError(err.errMsg || ERROR_DEFAULT);
            this._handleError(error, reject);
          },
          complete: () => {
            if (finalConfig.showLoading) {
              this.ui.hideLoading();
            }
          },
        });
      });
    });
  }

  // 将私有方法标记为 private
  private _handleError(error: any, reject: (reason?: any) => void): void {
    // 执行错误拦截器
    const finalError = this.errorInterceptors.reduce(
      (err, interceptor) => interceptor(err),
      error
    );
    reject(finalError);
  }

  // 为各个方法也加上泛型支持
  public get<T = any>(
    url: string,
    data?: object,
    options?: Omit<IRequestOption, "url" | "data" | "method">
  ): Promise<T> {
    return this.request<T>({ ...options, url, data, method: "GET" });
  }

  public post<T = any>(
    url: string,
    data?: object,
    options?: Omit<IRequestOption, "url" | "data" | "method">
  ): Promise<T> {
    return this.request<T>({ ...options, url, data, method: "POST" });
  }

  public put<T = any>(
    url: string,
    data?: object,
    options?: Omit<IRequestOption, "url" | "data" | "method">
  ): Promise<T> {
    return this.request<T>({ ...options, url, data, method: "PUT" });
  }

  public delete<T = any>(
    url: string,
    data?: object,
    options?: Omit<IRequestOption, "url" | "data" | "method">
  ): Promise<T> {
    return this.request<T>({ ...options, url, data, method: "DELETE" });
  }
}

// 假设 urlConfig 返回一个带特定结构的对象
const { backendBaseUrl }: { backendBaseUrl: string } = urlConfig();

const fetch = new HttpRequest({
  baseUrl: backendBaseUrl,
});

const handleLoginInvalid = (): void => {
  wx.clearStorage();
  const pages = getCurrentPages();
  const currentPage = pages[pages.length - 1];

  // 检查 currentPage 是否存在，避免运行时错误
  if (currentPage && currentPage.route?.indexOf("login") === -1) {
    fetch.ui
      .showModal({
        title: ERROR_LOGIN_TITLE,
        content: ERROR_LOGIN_MSG,
        showCancel: false,
      })
      .then((res) => {
        if (res.confirm) {
          // TODO: Implement real logic
          wx.navigateTo({ url: "/pages/login/login" });
        }
      });
  }
};

// --- 4. Global Interceptor ---

fetch.useRequestInterceptor((config) => {
  const token = wx.getStorageSync<string>(LOCALSTORAGE_TOKEN_KEY);
  if (token) {
    // 确保 header 存在
    if (!config.header) {
      config.header = {};
    }
    config.header["Authorization"] = `Bearer ${token}`;
  }
  return config;
});

fetch.useResponseInterceptor(
  (response) => {
    // response.data 的类型现在是 IServerResponse<T>
    const { statusCode, data: resData } = response;

    if (statusCode >= 200 && statusCode < 300) {
      // 业务成功
      if (resData.code === 0) {
        return resData.data; // 直接返回 data 字段，类型为 T
      }
      // 业务失败
      throw new RequestError(
        resData.msg || ERROR_DEFAULT,
        resData.code,
        resData.data
      );
    }
    // HTTP 状态码错误
    throw new RequestError(
      `请求失败，状态码: ${statusCode}`,
      statusCode,
      resData
    );
  },
  (error) => {
    if (error.code === 401 || error.code === 403) {
      console.log("no login or login expired");
      // handleLoginInvalid(); // Rewrite the function if want autologin
    } else if (error instanceof RequestError) {
      fetch.ui.showToast(error.message);
    } else {
      fetch.ui.showToast(ERROR_DEFAULT);
      console.error("Unhandled error in interceptor:", error);
    }
    return Promise.reject(error);
  }
);

export default fetch;
