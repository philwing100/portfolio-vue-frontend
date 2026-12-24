<template>
  <div>
    <div v-if="!isAuthenticated" class="login-container">
      <h1>Login</h1>
      <button type="button" class="add-button login-button" @click="redirectToGoogleSignIn">Sign in with Google</button>
    </div>

    <div v-if="isAuthenticated" class="logged-in-container">
      <h1 class="welcome">Welcome, {{ user.email }}</h1>
      <button type="button" class="add-button login-button" @click="logout">Logout</button>
    </div>
  </div>
</template>

<script>
import { mapState } from 'vuex'; // Importing Vuex to access state
import { baseURL } from '../axios'; // Importing the base URL from axios
import { isNative, startNativeLogin } from '../native.js';

export default {
  name: 'LoginComponent',
  computed: {
    ...mapState(['isAuthenticated', 'user']), // Accessing authentication state and user data from Vuex store
  },
  methods: {
    redirectToGoogleSignIn() {
      // Android app: Google login has to run in the system browser (see src/native.js).
      if (isNative()) {
        startNativeLogin(baseURL);
        return;
      }
      // Redirecting to Google login
      window.location.href = `${baseURL}/auth/google`;
    },
    async logout() {
      try {
        await this.$store.dispatch('logout'); // Dispatching the logout action to Vuex
        this.$router.push('/login'); // Redirect to login page after logging out
      } catch (error) {
        console.error('Logout error:', error); // Logging any errors that occur during logout
      }
    },
  },
  mounted() {
    // Call handleGoogleLogin when the component is mounted
    this.$store.dispatch('handleGoogleLogin');
  },
};
</script>

<style scoped>
.login-container, .logged-in-container {
  text-align: center;
  margin-top: 20px;
  justify-content: center;
  display: flex;
  flex-direction: column;
}

/* Looks like the shared .add-button (ListElement.css); a real <button> so keyboards and screen readers work */
.login-button {
  max-width: 300px;
  margin: 0 auto;
  font-family: inherit;
  line-height: inherit;
}

/* A long email address wraps instead of widening the page */
.welcome {
  overflow-wrap: anywhere;
  padding: 0 1rem;
}

@media (max-width: 768px) {
  .login-button {
    min-height: var(--tap-target-min, 44px);
  }
}
</style>
