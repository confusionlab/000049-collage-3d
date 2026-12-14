import {createServer} from 'vite';
import {worldStoragePlugin} from '../scripts/world-storage.mjs';
import {settingsStoragePlugin} from '../scripts/settings-storage.mjs';
const root=process.argv[2];if(!root)throw new Error('Provide temporary QA storage directory');
const server=await createServer({configFile:false,root:process.cwd(),plugins:[worldStoragePlugin({root}),settingsStoragePlugin({root})],server:{host:'127.0.0.1',port:5197,strictPort:true,watch:{ignored:['**/artifacts/**']}}});await server.listen();console.log('QA server restarted with current schema');
