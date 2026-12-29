import { Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";

const RequireAuth = ({ children }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status">
        Checking your session...
      </div>
    );
  }

  return user ? children : <Navigate to="/login" replace />;
};

export default RequireAuth;
