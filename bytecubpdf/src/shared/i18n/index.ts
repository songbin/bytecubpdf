import { createI18n } from 'vue-i18n'
import enCommon from './locales/en-us/common.json'
import enPdfts from './locales/en-us/pdfts.json'
import zhCommon from './locales/zh-cn/common.json'
import zhPdfts from './locales/zh-cn/pdfts.json'
import zhSettingsLeftside from './locales/zh-cn/settings/leftside.json'
import zhSettingsStorage from './locales/zh-cn/settings/storage.json'
import zhSettingsModel from './locales/zh-cn/settings/model.json'
import zhSettingsDocumentServices from './locales/zh-cn/settings/documentServices.json'
import zhReading from './locales/zh-cn/reading.json'
import enSettingsLeftside from './locales/en-us/settings/leftside.json'
import enSettingsStorage from './locales/en-us/settings/storage.json'
import enSettingsModel from './locales/en-us/settings/model.json'
import enSettingsDocumentServices from './locales/en-us/settings/documentServices.json'
import enReading from './locales/en-us/reading.json'



export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: 'zh-cn',
  messages: {
    'en-us': {
      common: enCommon,
      pdfts: enPdfts,
      reading: enReading,
      settings: {
        leftside:enSettingsLeftside,
        storage: enSettingsStorage,
        model: enSettingsModel,
        documentServices: enSettingsDocumentServices
      }
    },
    'zh-cn': {
      common: zhCommon,
      pdfts: zhPdfts,
      reading: zhReading,
      settings: {
        leftside:zhSettingsLeftside,
        storage: zhSettingsStorage,
        model: zhSettingsModel,
        documentServices: zhSettingsDocumentServices
      }
    }
  }
})
