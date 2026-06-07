import { useEffect, useState } from 'react';

const CustomCursor = () => {
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [hovering, setHovering] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Only on desktop
    if ('ontouchstart' in window) return;

    const move = (e: MouseEvent) => {
      setPos({ x: e.clientX, y: e.clientY });
      setVisible(true);
    };

    const checkHover = () => {
      const el = document.elementFromPoint(pos.x, pos.y);
      const isImage = el?.closest('[data-cursor="lens"]') !== null || el?.tagName === 'IMG';
      setHovering(isImage);
    };

    window.addEventListener('mousemove', move);
    const interval = setInterval(checkHover, 100);

    return () => {
      window.removeEventListener('mousemove', move);
      clearInterval(interval);
    };
  }, [pos.x, pos.y]);

  if (!visible || 'ontouchstart' in window) return null;

  return (
    <div
      className="fixed pointer-events-none z-[999] mix-blend-difference transition-transform duration-200"
      style={{
        left: pos.x,
        top: pos.y,
        transform: `translate(-50%, -50%) scale(${hovering ? 1 : 0})`,
      }}
    >
      {/* Aperture ring */}
      <div
        className={`rounded-full border-2 border-foreground flex items-center justify-center transition-all duration-300 ${
          hovering ? 'w-16 h-16 opacity-100' : 'w-4 h-4 opacity-0'
        }`}
      >
        <div className="w-3 h-3 rounded-full border border-foreground" />
      </div>
    </div>
  );
};

export default CustomCursor;
