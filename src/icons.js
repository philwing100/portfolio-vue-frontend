// Font Awesome icons (T-041). The app uses the bundled SVG packages only: no Font Awesome
// stylesheet, webfont or CDN, so icons work offline and in the Capacitor build.
//
// Every icon the app shows is registered here once, and <font-awesome-icon> is a global
// component (registered in main.js). To use a new icon, import it below and add it to
// `library.add`, then write <font-awesome-icon icon="name" /> (solid) or
// <font-awesome-icon :icon="['fab', 'name']" /> (brands). See src/components/UI.md → Icons.
import { library, config } from '@fortawesome/fontawesome-svg-core';
import { FontAwesomeIcon } from '@fortawesome/vue-fontawesome';
import {
  faAlignLeft,
  faChevronDown,
  faClock,
  faCode,
  faDatabase,
  faEnvelope,
  faGear,
  faHourglassHalf,
  faInbox,
  faMagnifyingGlass,
  faPlus,
  faRepeat,
  faRobot,
  faTerminal,
  faTrash,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import {
  faCss3,
  faGitAlt,
  faGithub,
  faHtml5,
  faJava,
  faJs,
  faLinkedin,
  faLinux,
  faMicrosoft,
  faNodeJs,
  faPython,
  faUbuntu,
  faVuejs,
} from '@fortawesome/free-brands-svg-icons';
// T-053: the command menu's commands
import {
  faBookOpen,
  faCalendar,
  faCalendarDay,
  faCalendarWeek,
  faChartLine,
  faFire,
  faHouse,
  faTableColumns,
  faUser,
} from '@fortawesome/free-solid-svg-icons';

// svg-core injects its small stylesheet (sizing of .svg-inline--fa) itself; keep that default.
config.autoAddCss = true;

library.add(
  // solid
  faAlignLeft,
  faChevronDown,
  faClock,
  faCode,
  faDatabase,
  faEnvelope,
  faGear,
  faHourglassHalf,
  faInbox,
  faMagnifyingGlass,
  faPlus,
  faRepeat,
  faRobot,
  faTerminal,
  faTrash,
  faXmark,
  // brands
  faCss3,
  faGitAlt,
  faGithub,
  faHtml5,
  faJava,
  faJs,
  faLinkedin,
  faLinux,
  faMicrosoft,
  faNodeJs,
  faPython,
  faUbuntu,
  faVuejs,
);

// T-053: the command menu's commands
library.add(faBookOpen, faCalendar, faCalendarDay, faCalendarWeek, faChartLine, faFire, faHouse, faTableColumns, faUser);

export { FontAwesomeIcon };
