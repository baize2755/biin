import {createRoot} from 'react-dom/client';
import OpcGuide from './OpcGuide';

// The anonymous reader has no account bridge, API clients or workspace storage.
createRoot(document.getElementById('reader')!).render(<OpcGuide/>);
