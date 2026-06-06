import './shared/device-polyfill'
import { MessageBuilder } from './shared/message'
import { getPackageInfo } from '@zos/app'
import * as ble from '@zos/ble'

App({
  globalData: {
    messageBuilder: null
  },
  onCreate(options) {
    console.log('app on create invoke')
    try {
      const { appId } = getPackageInfo()
      const messageBuilder = new MessageBuilder({ appId, appDevicePort: 20, appSidePort: 0, ble })
      this.globalData.messageBuilder = messageBuilder
      messageBuilder.connect()
    } catch (e) {
      console.log('Error initializing MessageBuilder:', e)
    }
  },

  onDestroy(options) {
    console.log('app on destroy invoke')
    if (this.globalData.messageBuilder) {
      this.globalData.messageBuilder.disConnect()
    }
  }
})