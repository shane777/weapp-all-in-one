import { IAppOption } from '../../../typings';

Page({
  data: {
    currentTime: '',
  },
  onLoad() {
    const app = getApp<IAppOption>();
    this.setData({
      currentTime: app.globalData.dayjs().format('YYYY-MM-DD HH:mm:ss'),
    });
  },
});