import { createContext, useContext, type ReactNode } from 'react';
import type { AppServices } from '../application/createServices';

const ServicesContext = createContext<AppServices | null>(null);

/** Gives every screen the services built at startup (phase-2 Task 22). `app/` reaches data only through these. */
export function ServicesProvider({ services, children }: { services: AppServices; children: ReactNode }) {
  return <ServicesContext.Provider value={services}>{children}</ServicesContext.Provider>;
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (services === null) throw new Error('useServices must be used inside a ServicesProvider');
  return services;
}
