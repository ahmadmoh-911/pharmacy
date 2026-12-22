// GitHub Pages extras: 404.html lets a direct link such as /pharmacy/pos open
// the app, and .nojekyll makes Pages serve the files untouched.
import { copyFileSync, writeFileSync } from 'node:fs'

copyFileSync('dist/index.html', 'dist/404.html')
writeFileSync('dist/.nojekyll', '')
