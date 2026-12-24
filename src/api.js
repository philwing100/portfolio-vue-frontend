import { instance as axios } from './axios'; // Import your configured Axios instance
import store from './store'; // Import the Vuex store to access sessionId and other state


// Validate token function (defined once and reused)
function validateToken() {
  const { token } = store.state;
  if (!token) {
    throw new Error('No token ID found. User may not be authenticated.');
  }else{
    axios.defaults.headers.common['authorization'] = `${token}`;
  }
}

// Set the default Authorization header for all requests

// API call to create or update the "list object" for a page/date
// BACKEND NOTE:
//   The `data` payload is now a JSON object with the shape:
//   {
//     parent_page: 'dashboard',          // logical owner of the list object
//     date: 'YYYY-MM-DD',                // day these lists belong to
//     lists: [                           // array of lists rendered in the dashboard
//       {
//         title: string,
//         visible: boolean,
//         color: string,
//         items: [                       // each item is the task structure used by DailyCalendar/ListElement
//           {
//             textString: string,
//             scheduledDate: 'YYYY-MM-DD',
//             scheduledTime: 'h:mmam/pm',
//             scheduledStartTime: 'h:mmam/pm',
//             scheduledEndTime: 'h:mmpm',
//             taskTimeEstimate: number,   // minutes
//             recurringTask: boolean,
//             recurringFrequency?: 'daily' | 'weekly' | 'monthly',
//             dueDateCheckbox: boolean,
//             dueDate: string | null,
//             complete: boolean,
//             status?: 'todo' | 'in-progress' | 'done'  // kanban column; `complete` wins
//                                                       // (complete -> done), see KanbanBoard
//             recurringTaskId?: string, recurringDate?: 'YYYY-MM-DD',  // recurring instance (T-006)
//             // T-012 task metadata (all optional; see src/taskMeta.js):
//             itemId?: string,             // stable UUID (T-010), the task's id everywhere
//             description?: string,        // multi-line notes
//             createdAt?: ISO string,      // backfilled on the next save for older items
//             updatedAt?: ISO string,      // last edit made in the app
//             completedAt?: ISO string,    // set/cleared together with `complete`
//             attempts?: number,           // times moved off a past day unfinished
//             history?: [{ date: 'YYYY-MM-DD', outcome: 'completed' | 'missed' | 'moved' }], // max 50
//             source?: 'manual' | 'backlog' | 'recurring',
//             boardRank?: number,          // T-058: order within its board column (lower = higher up;
//                                          // unranked cards follow in list order), see src/boardRank.js
//           },
//           ...
//         ]
//       },
//       ...
//     ]
//   }
//   Backlog (parent_page 'backlog', date '2000-01-01', src/backlog.js): lists[0] 'Backlog' holds
//   the backlog items in rank order ({ id, textString, createdAt, iterationId?, ... }, `ordered:
//   true`, T-058); lists[1] 'Iterations' (T-068, hidden) holds iteration metadata items
//   { id: 'wk-YYYY-MM-DD', name?, goal?, state?, closedAt?, summary? }.
//   The backend should persist this whole structure (e.g. one row per
//   (parent_page, date) with a JSON column containing `lists`).
export async function createList(listData) {
  validateToken();
  
  try {
    const response = await axios.post(
      '/lists/',
      {
        action: 'createList',
        // listData is already a structured object representing the full list object
        data: JSON.stringify(listData),
      }
    );
    return response.data;
  } catch (error) {
    console.warn('Error creating list:', error, ...arguments);
    throw error;
  }
}

// API call to get a list object
// `identifier` can be:
//   - string  -> treated as legacy `list_title`
//   - object  -> treated as a new-style filter, e.g.
//                { parent_page: 'dashboard', date: 'YYYY-MM-DD' }
// BACKEND NOTE:
//   When `params` contains `parent_page` and `date`, the backend should
//   return the full list object in the same shape described above, e.g.:
//   {
//     message: 'Success',
//     data: {
//       parent_page: 'dashboard',
//       date: 'YYYY-MM-DD',
//       lists: [ /* same structure as in createList */ ]
//     }
//   }
//   For legacy callers that only send `list_title`, the existing
//   behaviour (returning a flat array of items) can be preserved.
export async function getList(identifier) {
  validateToken();

  const params =
    typeof identifier === 'object' && identifier !== null
      ? identifier
      : { list_title: identifier };

  try {
    const response = await axios.post(
      '/lists/',
      {
        action: 'getList',
        params,
      }
    );
    return response.data;
  } catch (error) {
    console.warn('Error fetching list:', error, ...arguments);
    throw error;
  }
}

// Generic GET request with token validation
export async function axiosGet(url, params = {}) {
  // Validate token before making the API call
  validateToken();

  try {
    const response = await axios.get(url, {
      params, // Query parameters
    });
    return response.data;
  } catch (error) {
    console.warn('Error with GET request:', error, ...arguments);
    throw error;
  }
}

// Generic POST request with token validation
export async function axiosPost(url, action, data = {}) {
  validateToken();
//console.log(data);
  try {
    const response = await axios.post(
      url,
      {
        action: action,
        data: JSON.stringify(data),
      }
    );
          
    return response.data;
  } catch (error) {
    console.warn('Error with POST request:', error, ...arguments);
    throw error;
  }
}

export async function getStreaks() {
  // Validate token before making the API call
  validateToken();

  try {
    const response = await axios.post(
      '/streaks/',
      {
        action: 'getStreaks',
        params: {},
      }
    );
    return response.data;
  } catch (error) {
    console.warn('Error fetching streaks:', error, ...arguments);
    throw error;
  }
}

// ── Study API stubs (backend not yet implemented) ─────────────────────────
// Replace the null returns with real axios calls once the backend is ready.

export async function getStudyData() {
  // TODO: return axios.post('/study/', { action: 'getStudyData' }).then(r => r.data)
  return null;
}

export async function saveStudyData(/* data */) {
  // TODO: return axios.post('/study/', { action: 'saveStudyData', data: JSON.stringify(data) })
  return null;
}

// ──────────────────────────────────────────────────────────────────────────

// Habit streaks (T-036). Rows come back snake_case; map them with fromApi() in src/streaks.js.

// Create (no `id`: the server picks it and returns the row) or edit (the user's own `id`) a habit.
export async function updateStreak(updatedHabit) {
  return axiosPost('/streaks/', 'updateStreak', { updatedHabit });
}

// Check in today. `{ success: false }` means it was already counted today; `data` is the row.
export async function incrementStreak(id) {
  return axiosPost('/streaks/', 'incrementStreak', { id });
}

export async function deleteStreak(habitId) {
  return axiosPost('/streaks/', 'deleteStreak', { habitId });
}