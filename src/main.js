import { createApp } from 'vue';
import App from './App.vue';
import './views/cssViews/globals.css'; // default theme colours (overridden by saved siteColors)
import store from './store';
import router from './router';
import axios from 'axios';
import { startTokenRefreshTimer, baseURL } from './axios';
import { startReviewSync } from './studyOffline/reviewSync';
import { startDaySync } from './daySync';
import { FontAwesomeIcon } from './icons'; // T-041: registers every icon once
import { initNativeApp, notifyAppReady } from './native.js';

axios.defaults.withCredentials = true;

const app = createApp(App);

app.use(store);
app.use(router);
app.component('font-awesome-icon', FontAwesomeIcon);

// On initial load, derive auth state from any stored token (refreshing it if it's
// a day old), then keep the session alive while the app stays open.
store.dispatch('checkAuth').finally(() => {
	app.mount('#app');
	startTokenRefreshTimer();
	startReviewSync(); // T-019: send flashcard reviews queued while offline
	startDaySync(); // T-039: send dashboard days whose save failed (or was made offline)
	// Android app only (no-ops on the web): the OTA updater keeps this bundle only if it gets this far,
	// and login deep links (com.phillipring.portfolio://auth?code=...) are handled here.
	notifyAppReady();
	initNativeApp({
		exchange: async (code, verifier) => (await axios.post(`${baseURL}/auth/app/exchange`, { code, verifier }, { withCredentials: false })).data.token,
		onToken: async (token) => {
			store.commit('SET_TOKEN', token);
			await store.dispatch('checkAuth');
			router.push('/');
		},
	});
});
