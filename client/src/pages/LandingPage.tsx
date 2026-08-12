import Footer from '../components/footer/Footer';
import ContactSection from '../components/landing/ContactSection';
import FaqSection from '../components/landing/FaqSection';
import Hero from '../components/landing/Hero';
import HowItWorksSection from '../components/landing/HowItWorksSection';
import PricingSection from '../components/landing/PricingSection';
import ServicesSection from '../components/landing/ServicesSection';
import ShowcaseSection from '../components/landing/ShowcaseSection';
import TestimonialsSection from '../components/landing/TestimonialsSection';
import TrustSection from '../components/landing/TrustSection';
import Navbar from '../components/navbar/Navbar';

export default function LandingPage() {
  return (
    <>
      <Navbar />
      <main>
        <Hero />
        <TrustSection />
        <ServicesSection />
        <HowItWorksSection />
        <ShowcaseSection />
        <PricingSection />
        <TestimonialsSection />
        <FaqSection />
        <ContactSection />
      </main>
      <Footer />
    </>
  );
}
