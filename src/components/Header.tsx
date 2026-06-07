import { useState, useEffect, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { Link, useLocation } from 'react-router-dom';

const navLinks = [
  { label: 'Home', path: '/' },
  { label: 'Portfólio', path: '/portfolio' },
  { label: 'Ensaios', path: '/ensaios' },
  { label: 'Serviços', path: '/servicos' },
  { label: 'Contato', path: '/contato' },
];

const mobileNavLinks = [...navLinks, { label: 'Infos', path: '/infos' }];

const isActivePath = (pathname: string, path: string) => {
  if (path === '/') return pathname === '/';
  if (path === '/portfolio') return pathname === '/projetos' || pathname === '/portfolio' || pathname.startsWith('/project/');
  return pathname === path || pathname.startsWith(`${path}/`);
};

const Header = () => {
  const [visible, setVisible] = useState(true);
  const location = useLocation();
  const frameRef = useRef<number | null>(null);

  const handleScroll = useCallback(() => {
    if (frameRef.current !== null) return;

    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = null;

      const currentY = window.scrollY || document.documentElement.scrollTop || 0;
      const hero = document.getElementById('hero');
      const gallery = document.getElementById('gallery');
      const safeAreaTop = Number.parseFloat(
        window.getComputedStyle(document.documentElement).getPropertyValue('--safe-area-top')
      ) || 0;
      const hideThreshold = Math.max(96, safeAreaTop + 72);
      const galleryReachedHeader = gallery
        ? gallery.getBoundingClientRect().top <= hideThreshold
        : false;

      if (galleryReachedHeader) {
        setVisible(false);
        return;
      }

      if (!hero) {
        setVisible(currentY < 32);
        return;
      }

      const heroBottom = hero.getBoundingClientRect().bottom;
      setVisible(heroBottom > hideThreshold);
    });
  }, []);

  useEffect(() => {
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, [handleScroll, location.pathname]);

  return (
    <motion.header
      initial={{ y: 0 }}
      animate={{ opacity: visible ? 1 : 0, y: visible ? 0 : -12 }}
      transition={{ duration: 0.3, ease: [0.25, 0.46, 0.45, 0.94] }}
      className={`public-site-header fixed inset-x-0 top-0 z-[100] border-transparent bg-transparent transition-all duration-500 md:border-b md:border-transparent md:backdrop-blur-0 ${
        visible ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      data-state={visible ? 'visible' : 'hidden'}
    >
      <style>{`
        :root {
          --header-y: ${visible ? '0px' : '-12px'};
          --header-offset: ${visible ? 'var(--nav-height)' : '0px'};
        }
      `}</style>

      <div className="site-mobile-nav md:hidden">
        <Link
          to="/"
          className="site-mobile-nav__brand"
          aria-label="Mayra Balboni - início"
        >
          Mayra Balboni
        </Link>

        <nav className="site-mobile-nav__links" aria-label="Navegação principal">
          {mobileNavLinks.map((link) => {
            const isActive = isActivePath(location.pathname, link.path);

            return (
              <motion.div
                key={link.path}
                whileHover={{ x: 4 }}
                transition={{ type: "spring", stiffness: 400, damping: 17 }}
                className="site-mobile-nav__item-wrap"
              >
                {isActive ? (
                  <motion.div
                    layoutId="activeDotMobile"
                    className="site-mobile-nav__dot"
                    transition={{ duration: 0.3 }}
                  />
                ) : null}

                <Link
                  to={link.path}
                  aria-current={isActive ? 'page' : undefined}
                  className={`site-mobile-nav__link ${isActive ? 'site-mobile-nav__link--active' : ''}`}
                >
                  {link.label}
                </Link>
              </motion.div>
            );
          })}
        </nav>
      </div>

      <nav className="relative hidden min-h-[var(--nav-height)] grid-cols-3 items-start gap-x-4 px-12 py-8 md:grid lg:px-20">
        <div className="flex w-auto justify-start pt-0.5">
          <Link
            to="/"
            className="font-body text-[13px] font-bold uppercase tracking-[0.3em] text-white transition-all duration-500 hover:tracking-[0.4em]"
          >
            Mayra Balboni
          </Link>
        </div>

        <div className="flex w-auto translate-x-12 justify-center overflow-visible pb-0 lg:translate-x-20">
          <div className="flex min-w-0 flex-col items-start gap-1">
            {navLinks.map((link) => (
              <motion.div
                key={link.path}
                whileHover={{ x: 4 }}
                transition={{ type: "spring", stiffness: 400, damping: 17 }}
                className="relative flex items-center"
              >
                {isActivePath(location.pathname, link.path) && (
                  <motion.div
                    layoutId="activeDotDesktop"
                    className="absolute -left-4 h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                    transition={{ duration: 0.3 }}
                  />
                )}

                <Link
                  to={link.path}
                  className={`block px-2 py-0.5 font-body text-[13px] tracking-[0.1em] transition-all duration-300 ${
                    isActivePath(location.pathname, link.path)
                      ? 'font-bold text-white opacity-100'
                      : 'text-white/40 hover:text-white hover:opacity-100'
                  }`}
                >
                  {link.label}
                </Link>
              </motion.div>
            ))}
          </div>
        </div>

        <div className="flex w-auto justify-end pt-0.5">
          <motion.div
            whileHover={{ x: -4 }}
            transition={{ type: "spring", stiffness: 400, damping: 17 }}
            className="relative flex items-center"
          >
            {isActivePath(location.pathname, '/infos') && (
              <motion.div
                layoutId="activeDotDesktop"
                className="absolute -left-4 h-1.5 w-1.5 rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]"
                transition={{ duration: 0.3 }}
              />
            )}

            <Link
              to="/infos"
              className={`block px-2 py-0.5 font-body text-[13px] uppercase tracking-[0.3em] transition-all duration-300 ${
                isActivePath(location.pathname, '/infos')
                  ? 'font-bold text-white opacity-100'
                  : 'text-white/40 hover:text-white hover:opacity-100'
              }`}
            >
              Infos
            </Link>
          </motion.div>
        </div>
      </nav>
    </motion.header>
  );
};

export default Header;
