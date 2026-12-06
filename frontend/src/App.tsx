import { useState, useEffect } from 'react';
import EarthIntro from './components/EarthIntro';
import Dashboard from './components/Dashboard';
import ErrorBoundary from './components/ErrorBoundary';

function App() {
  const [showIntro, setShowIntro] = useState(true);

  useEffect(() => {
    try {
      const hasSeenIntro = sessionStorage.getItem('disasterlense_intro_seen');
      if (hasSeenIntro === 'true') {
        setShowIntro(false);
      }
    } catch (e) {
      console.warn('sessionStorage access failed:', e);
    }
  }, []);

  const handleEnter = () => {
    try {
      sessionStorage.setItem('disasterlense_intro_seen', 'true');
    } catch (e) {
      console.warn('sessionStorage setItem failed:', e);
    }
    setShowIntro(false);
  };

  return (
    <ErrorBoundary componentName="App Root">
      {showIntro ? (
        <EarthIntro onEnter={handleEnter} />
      ) : (
        <ErrorBoundary componentName="Dashboard">
          <Dashboard />
        </ErrorBoundary>
      )}
    </ErrorBoundary>
  );
}

export default App;
