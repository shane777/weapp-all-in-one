import dayjs from 'dayjs';

interface IGlobalData {
  dayjs: typeof dayjs;
}

export interface IAppOption {
  globalData: IGlobalData;
  userInfoReadyCallback?: WechatMiniprogram.GetUserInfoSuccessCallback;
}