import urlConfig from "../../env/url-config-by-mp";

const ERROR_DEFAULT = "网络请求异常";
const ERROR_LOGIN_TITLE = "登录提示";
const ERROR_LOGIN_MSG = "您的登录已失效，请重新登录";

const LOCALSTORAGE_TOKEN_KEY = "token";

// --- 1. UI handler  ---

// pass handler like this or use default

const defaultUIHandler = {
  showLoading: (title) => wx.showLoading({ title, mask: true }),
  hideLoading: () => wx.hideLoading(),
  showToast: (title) => wx.showToast({ title, icon: "none", duration: 2000 }),
  showModal: (options) => wx.showModal(options),
};

// --- 2. Error handler ---
class RequestError extends Error {
  constructor(message, code = -1, data = null) {
    super(message);
    this.name = "RequestError";
    this.code = code;
    this.data = data;
  }
}

// --- 3. Core request Class ---

class HttpRequest {
  /**
   * @param {object} config
   * @param {string} config.baseUrl
   * @param {object} [config.ui] - Optional UI handler
   * @param {function(string): void} [config.ui.showLoading] - 显示loading的处理函数
   * @param {function(): void} [config.ui.hideLoading] - 隐藏loading的处理函数
   * @param {function(string): void} [config.ui.showToast] - 显示toast的处理函数
   * @param {function(object): Promise<any>} [config.ui.showModal] - 显示modal的处理函数
   */
  constructor(config = {}) {
    this.baseUrl = config.baseUrl || "";
    this.ui = { ...defaultUIHandler, ...config.ui };

    this.requestInterceptors = [];
    this.responseInterceptors = [];
    this.errorInterceptors = [];
  }

  useRequestInterceptor(fulfilled) {
    this.requestInterceptors.push(fulfilled);
  }

  useResponseInterceptor(fulfilled, rejected) {
    this.responseInterceptors.push(fulfilled);
    if (rejected) {
      this.errorInterceptors.push(rejected);
    }
  }

  request(options) {
    const config = {
      showLoading: true,
      ...options,
      url: this.baseUrl + options.url,
    };

    let promise = Promise.resolve(config);
    this.requestInterceptors.forEach((interceptor) => {
      promise = promise.then(interceptor);
    });

    return promise.then((finalConfig) => {
      return new Promise((resolve, reject) => {
        if (finalConfig.showLoading) {
          this.ui.showLoading();
        }

        wx.request({
          ...finalConfig,
          success: (res) => {
            const response = { ...res, config: finalConfig };
            try {
              let result = this.responseInterceptors.reduce(
                (acc, i) => i(acc),
                response
              );
              resolve(result);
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

  _handleError(error, reject) {
    let finalError = this.errorInterceptors.reduce((err, i) => i(err), error);
    reject(finalError);
  }

  get(url, data, options) {
    return this.request({ ...options, url, data, method: "GET" });
  }
  post(url, data, options) {
    return this.request({ ...options, url, data, method: "POST" });
  }
  put(url, data, options) {
    return this.request({ ...options, url, data, method: "PUT" });
  }
  delete(url, data, options) {
    return this.request({ ...options, url, data, method: "DELETE" });
  }
}

const { backendBaseUrl } = urlConfig();

const fetch = new HttpRequest({
  baseUrl: backendBaseUrl,
  // or more options
});

const handleLoginInvalid = () => {
  wx.clearStorage();
  const pages = getCurrentPages();
  const currentPage = pages[pages.length - 1];

  if (currentPage && currentPage.route.indexOf("login") === -1) {
    fetch.ui.showModal({
      title: ERROR_LOGIN_TITLE,
      content: ERROR_LOGIN_MSG,
      showCancel: false,
      success: (res) => {
        if (res.confirm) {
          // TODO: Implement real logic
          wx.navigateTo({ url: "/pages/login/login" });
        }
      },
    });
  }
};

// --- 4. Global Interceptor ---

fetch.useRequestInterceptor((config) => {
  const token = wx.getStorageSync(LOCALSTORAGE_TOKEN_KEY);
  if (token) {
    if (!config.header) config.header = {};
    config.header["Authorization"] = `Bearer ${token}`;
  }
  return config;
});

fetch.useResponseInterceptor(
  (response) => {
    const { statusCode, data: resData } = response;
    if (statusCode >= 200 && statusCode < 300) {
      if (resData.code === 0) return resData.data;
      throw new RequestError(
        resData.msg || ERROR_DEFAULT,
        resData.code,
        resData.data
      );
    }
    throw new RequestError(`Request error for `, statusCode, resData);
  },
  (error) => {
    if (error.code === 401 || error.code === 403) {
      console.log("no login or login expired");
      // handleLoginInvalid(); // for example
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
