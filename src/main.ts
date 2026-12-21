import { t } from './i18n/pt';

document.title = t.appTitle;
const app = document.querySelector<HTMLDivElement>('#app');
if (app) app.textContent = t.appTitle;
