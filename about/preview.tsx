import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { StoreProvider } from '../context/StoreContext';
import { Navbar } from '../components/Navbar';
import { Home } from '../pages/Home';

createRoot(document.getElementById('home-preview')!).render(
  <StoreProvider>
    <MemoryRouter>
      <Navbar />
      <Home backdrop />
    </MemoryRouter>
  </StoreProvider>,
);
