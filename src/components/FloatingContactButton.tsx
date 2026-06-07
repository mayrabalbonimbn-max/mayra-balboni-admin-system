import { Link } from 'react-router-dom';

const FloatingContactButton = () => {
  return (
    <Link
      to="/contact"
      className="fixed bottom-6 right-6 z-40 text-muted-foreground hover:text-foreground text-[9px] font-body tracking-[0.3em] uppercase transition-colors"
    >
      Contact
    </Link>
  );
};

export default FloatingContactButton;
