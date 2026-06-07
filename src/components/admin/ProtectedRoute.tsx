import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import api from "@/lib/api";

const isJwtExpired = (token: string) => {
  try {
    const parts = token.split(".");
    if (parts.length < 2) return true;
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(payload));
    const exp = json?.exp;
    if (typeof exp !== "number") return false;
    return Date.now() >= exp * 1000;
  } catch {
    return true;
  }
};

const ProtectedRoute = () => {
  const location = useLocation();
  const [authState, setAuthState] = useState<"checking" | "allowed" | "denied">("checking");

  useEffect(() => {
    let isMounted = true;

    const validateToken = async () => {
      const token = localStorage.getItem("token");

      if (!token || isJwtExpired(token)) {
        localStorage.removeItem("token");
        if (isMounted) setAuthState("denied");
        return;
      }

      try {
        await api.get("/auth/me");
        if (isMounted) setAuthState("allowed");
      } catch {
        localStorage.removeItem("token");
        if (isMounted) setAuthState("denied");
      }
    };

    setAuthState("checking");
    validateToken();

    return () => {
      isMounted = false;
    };
  }, [location.pathname]);

  if (authState === "checking") {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#050505] px-6 text-center text-white">
        <p className="text-sm text-white/45">Validando acesso administrativo...</p>
      </div>
    );
  }

  if (authState === "denied") {
    return (
      <Navigate
        to="/admin/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  return <Outlet />;
};

export default ProtectedRoute;
