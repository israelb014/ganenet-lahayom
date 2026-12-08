import { start } from './main.js';
import './screens-search.js';
import { maybeNudge } from './screens-me.js';
import './screens-admin.js';

start().then(() => { maybeNudge(); window.addEventListener('hashchange', () => setTimeout(maybeNudge, 400)); });
