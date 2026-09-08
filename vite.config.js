import {defineConfig} from 'vite';
import {worldStoragePlugin} from './scripts/world-storage.mjs';
import {settingsStoragePlugin} from './scripts/settings-storage.mjs';

export default defineConfig({
  plugins:[worldStoragePlugin(),settingsStoragePlugin()],
  server:{watch:{ignored:['**/public/worlds/**','**/src/default-settings.json']}},
  build: {rollupOptions: {input: {app: 'index.html', collage: 'stage.html', library: 'lab.html', editor: 'editor.html'}}},
});
