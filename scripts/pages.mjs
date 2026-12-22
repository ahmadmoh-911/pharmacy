// GitHub Pages extras: 404.html lets a direct link such as /pharmacy/pos open
// the app, and .nojekyll makes Pages serve the files untouched. The Android APK
// goes next to index.html; without it the site hides its download prompt.
import { copyFileSync, existsSync, writeFileSync } from 'node:fs'

const APK = 'android/app/build/outputs/apk/release/app-release.apk'

copyFileSync('dist/index.html', 'dist/404.html')
writeFileSync('dist/.nojekyll', '')

if (existsSync(APK)) {
  copyFileSync(APK, 'dist/saydalitak.apk')
} else {
  console.warn(`No signed APK at ${APK}: run "npm run build:android" first to offer it on the site.`)
}
