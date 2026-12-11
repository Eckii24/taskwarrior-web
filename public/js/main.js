// Browser entry point (loaded via <script type="module"> after the global Vue build).
import * as TaskwarriorWeb from './index.js';

// Keep the former `window.TaskwarriorWeb` global for debugging from the console.
globalThis.TaskwarriorWeb = TaskwarriorWeb;

TaskwarriorWeb.mountTaskwarriorApp({ element: '#app' });
