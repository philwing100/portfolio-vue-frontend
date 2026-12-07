import DashboardWorld from '../views/Dashboard.vue';
import AboutMe from '@/views/AboutMe.vue';
import Board from '@/views/Board.vue';

export default [
  {
    path: '/',
    name: 'dashboard',
    component: DashboardWorld,
  },
  {
    path: '/board',
    name: 'Board',
    component: Board,
  },
    {
      path: '/about-me',
      name: 'AboutMe',
      component: AboutMe
    },
];
