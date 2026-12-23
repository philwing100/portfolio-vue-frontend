<!-- src/views/NotFound.vue -->
<template>
    <div class="not-found">
      <h1>404 - Page Not Found</h1>
      <p>The page you are looking for doesn't exist.</p>
      <router-link to="/" class="home-link">Go back to Home</router-link>
    </div>
  </template>
  
  <script>
  export default {
    name: 'NotFound',
  };
  </script>
  
  <style scoped>
  .not-found {
    text-align: center;
    margin-top: 50px;
  }

  /* On a phone the link gets a full-size tap target (it looks the same) */
  @media (max-width: 768px) {
    .home-link {
      display: inline-flex;
      align-items: center;
      min-height: var(--tap-target-min, 44px);
      padding: 0 0.75rem;
    }
  }
  </style>
  