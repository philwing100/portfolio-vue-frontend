import { createStore } from 'vuex';
import { instance as axios, refreshToken, ensureFreshToken, decodeToken } from './axios';

const store = createStore({
  state: {
    user: null,
    isAuthenticated: false,
    token: localStorage.getItem('token') || null,
    allFolders: [],
    allSets: [],
  },
  mutations: {
    SET_USER(state, user) {
      state.user = user;
      state.isAuthenticated = !!user;
    },
    LOGOUT(state) {
      state.user = null;
      state.isAuthenticated = false;
      state.token = null;
      localStorage.removeItem('token');  // Remove token from localStorage
    },
    SET_TOKEN(state, token) {
      state.token = token;
      localStorage.setItem('token', token);  // Store token in localStorage
    },
    SET_FOLDERS(state, folders) {
      state.allFolders = folders;
    },
    SET_SETS(state, sets) {
      state.allSets = sets;
    },
  },
  actions: {
    // Works out whether the stored token is still good. Refreshes it if it's a day old;
    // a 401 is refreshed-and-retried by the axios interceptor. Only a confirmed auth
    // failure logs the user out: network errors keep the user logged in.
    async checkAuth({ commit }) {
      if (!localStorage.getItem('token')) {
        commit('LOGOUT');
        return;
      }
      await ensureFreshToken();
      try {
        const response = await axios.get('/auth/check-auth');
        commit('SET_USER', response.data.user);
      } catch (error) {
        const status = error?.response?.status;
        if (status === 401 || status === 403) {
          commit('LOGOUT');
          return;
        }
        // Offline or server error: trust the stored token until it actually expires.
        const payload = decodeToken(localStorage.getItem('token') || '');
        if (payload && (!payload.exp || payload.exp * 1000 > Date.now())) {
          commit('SET_USER', { id: payload.id, email: payload.email });
        } else {
          commit('LOGOUT');
        }
      }
    },

    async handleGoogleLogin({ commit }) {
      const urlParams = new URLSearchParams(window.location.search);  // Capture URL parameters
      const token =
        urlParams.get('token') ||
        urlParams.get('access_token') ||
        urlParams.get('accessToken');  // Get the JWT token from the URL


      if (token) {
        commit('SET_TOKEN', token);  // Save the token in Vuex state and localStorage
        window.location.href = window.location.origin;
      } else if (urlParams.toString()) {
        // Only worth a warning when we came back from Google with parameters but no token;
        // a plain visit to /login has no query at all (T-024).
        console.warn('Token not found in the URL after Google login');
      }
    },

    async refreshToken() {
      try {
        return await refreshToken();
      } catch (error) {
        return null;
      }
    },

    async logout({ commit }) {
      try {
        await axios.post('/auth/logout');
      } catch (error) {
        console.warn('Logout error:', error);
      } finally {
        commit('LOGOUT');
      }
    },
  },
});

export default store;
