# Android app

1. Put the signing key and `signing.properties` in this folder (both are git-ignored), or point
   `ANDROID_SIGNING_PROPERTIES` at the file. `storeFile` is relative to that file:

   ```
   storeFile=saydalitak.jks
   storePassword=...
   keyAlias=saydalitak
   keyPassword=...
   ```

2. Raise `version` in `package.json`. Android refuses to install an older version over a newer one.
3. `npm run build:android` writes `app/build/outputs/apk/release/app-release.apk`.
4. `npm run build:pages` copies that APK into the site as `saydalitak.apk`.

Every update must be signed with the same key. With another key, people have to uninstall the app
first, which deletes the data on their phone.
