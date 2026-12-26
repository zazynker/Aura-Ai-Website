import { useEffect } from 'react';

// Keep legacy hash links pointing to the same indexable page as search results.
export const About = () => {
  useEffect(() => { window.location.replace('/about'); }, []);
  return <a href="/about">About Dogmilk AI</a>;
};
