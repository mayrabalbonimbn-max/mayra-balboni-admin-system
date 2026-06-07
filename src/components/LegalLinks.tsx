import { Link } from "react-router-dom";

const legalLinks = [
  { to: "/privacidade", label: "Privacidade" },
  { to: "/termos", label: "Termos" },
  { to: "/cookies", label: "Cookies" },
  { to: "/preferencias-de-cookies", label: "Preferências de cookies" },
];

type LegalLinksProps = {
  className?: string;
  linkClassName?: string;
};

const LegalLinks = ({ className = "", linkClassName = "" }: LegalLinksProps) => (
  <nav className={className} aria-label="Links legais">
    {legalLinks.map((item) => (
      <Link key={item.to} to={item.to} className={linkClassName}>
        {item.label}
      </Link>
    ))}
  </nav>
);

export default LegalLinks;
