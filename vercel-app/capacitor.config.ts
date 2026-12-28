/* eslint-disable @typescript-eslint/no-require-imports -- Node에서 단일 Origin 모듈 재사용 */
const { resolveDeployPublicOrigin } = require('./lib/deploy-public-origin.cjs') as {
  resolveDeployPublicOrigin: () => string
}

const origin = resolveDeployPublicOrigin()
/** 전체 URL을 직접 지정할 때만 사용. 미설정 시 DEPLOY_PUBLIC_ORIGIN 기준으로 /pos/login */
const remotePosUrl = process.env.CAPACITOR_POS_URL?.trim() || `${origin}/pos/login`
/** 홀 APK가 메인 POS LAN 허브(http)로 이동할 수 있게 한다. 끄려면 CAPACITOR_ALLOW_LAN_HUB=0 */
const allowLanHub = String(process.env.CAPACITOR_ALLOW_LAN_HUB || '1').trim() !== '0'

const config = {
  appId: 'com.choongman.erp.pos',
  appName: 'Choongman POS',
  webDir: '.next',
  bundledWebRuntime: false,
  server: {
    url: remotePosUrl,
    cleartext: remotePosUrl.startsWith('http://') || allowLanHub,
    androidScheme: 'https',
    allowNavigation: [
      '*.supabase.co',
      '*.vercel.app',
      '*.omnifoodtech.com',
      'omnifoodtech.com',
      '192.168.*.*',
      '10.*.*.*',
      '172.16.*.*',
      '172.17.*.*',
      '172.18.*.*',
      '172.19.*.*',
      '172.20.*.*',
      '172.21.*.*',
      '172.22.*.*',
      '172.23.*.*',
      '172.24.*.*',
      '172.25.*.*',
      '172.26.*.*',
      '172.27.*.*',
      '172.28.*.*',
      '172.29.*.*',
      '172.30.*.*',
      '172.31.*.*',
    ],
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
  },
}

export default config
