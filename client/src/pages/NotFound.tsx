import { ArrowRight, Compass } from 'lucide-react';
import Logo from '../components/Logo';

export default function NotFound() {
  return (
    <main className="not-found">
      <div className="container not-found-inner">
        <a className="brand" href="/" aria-label="WebWaale — home">
          <Logo />
          <span className="brand-name">
            Web<span>Waale</span>
          </span>
        </a>
        <p className="not-found-code" aria-hidden="true">
          404
        </p>
        <h1>This page took a wrong turn</h1>
        <p className="not-found-text">
          The page you’re looking for doesn’t exist or has moved. Let’s get you back to the good
          stuff — our websites, pricing and how to contact us.
        </p>
        <a className="btn btn-primary btn-lg" href="/">
          <Compass size={18} aria-hidden="true" />
          Back to the homepage
          <ArrowRight size={18} aria-hidden="true" />
        </a>
      </div>
    </main>
  );
}
