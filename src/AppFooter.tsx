// show the release copyright on the carousel and in the library

import { build } from '../package.json';

export function AppFooter() {
  return (
    <footer className="page-footer">
      <span>Side Quest.</span>
      <span>{build.copyright}</span>
    </footer>
  );
}
