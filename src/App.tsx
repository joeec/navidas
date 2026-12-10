import { useEffect, useState } from 'react';
import { AdminPage } from './pages/AdminPage';
import { PublicPage } from './pages/PublicPage';

function getRoute(): 'public' | 'admin' {
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'public';
}

export function App() {
  const [route, setRoute] = useState<'public' | 'admin'>(() => getRoute());

  useEffect(() => {
    const onPopState = () => setRoute(getRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function navigate(next: 'public' | 'admin') {
    const targetPath = next === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRoute(next);
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#1C2420]">
      {route === 'admin' ? (
        <AdminPage onGoPublic={() => navigate('public')} />
      ) : (
        <PublicPage onGoAdmin={() => navigate('admin')} />
      )}
    </div>
  );
}

export default App;
