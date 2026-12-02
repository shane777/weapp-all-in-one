import dayjs from 'dayjs';

App({
  globalData: {
    dayjs,
  },
  onLaunch() {
    console.log('App launched.');
  },
  onShow() {
    console.log('App shown.');
  },
  onHide() {
    console.log('App hidden.');
  },
});