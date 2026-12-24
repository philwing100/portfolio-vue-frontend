import DashboardWorld from '../views/Dashboard.vue';
import AboutMe from '@/views/AboutMe.vue';
import Board from '@/views/Board.vue';

// meta.fixedHeight: the page is exactly one screen and its own panels scroll; the app shell
// (.app-content, SideBar.vue) doesn't scroll it as a whole (T-040).
export default [
  {
    path: '/',
    name: 'dashboard',
    component: DashboardWorld,
    meta: { fixedHeight: true },
  },
  {
    path: '/board',
    name: 'Board',
    component: Board,
    meta: { fixedHeight: true },
  },
  {
    path: '/about-me',
    name: 'AboutMe',
    component: AboutMe,
    meta: { fixedHeight: true }, // FullPage.vue: wheel-driven sections (desktop), snap scrolling (phones)
  },
];
