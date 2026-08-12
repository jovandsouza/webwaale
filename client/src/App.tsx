import { Route, Routes } from 'react-router-dom';
import AdminPage from './pages/AdminPage';
import LandingPage from './pages/LandingPage';
import NotFound from './pages/NotFound';
import OnboardingPage from './pages/OnboardingPage';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/admin" element={<AdminPage />} />
      <Route path="/onboarding/:token" element={<OnboardingPage />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
