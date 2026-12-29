import { createClient } from "@supabase/supabase-js";
import { supabase } from "../utils/supabase.js";

export const verifyToken = async (req, res, next) => {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Authentication is required.",
    });
  }

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      const isAuthError = Number.isInteger(error?.status) &&
        error.status >= 400 &&
        error.status < 500;
      return res.status(isAuthError ? 401 : 503).json({
        success: false,
        message: isAuthError
          ? "Your session is invalid. Please sign in again."
          : "Unable to verify your session right now.",
      });
    }

    req.user = data.user;
    req.supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_PUBLISHABLE_KEY,
      {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { autoRefreshToken: false, persistSession: false },
      },
    );
    return next();
  } catch (error) {
    console.error("Profile authentication failed:", error);
    return res.status(503).json({
      success: false,
      message: "Unable to verify your session right now.",
    });
  }
};