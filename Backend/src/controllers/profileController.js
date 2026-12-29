import { randomUUID } from "node:crypto";
import path from "node:path";

// =====================================================
// GET USER PROFILE
// GET /api/profile/:id
// =====================================================

export const getProfile = async (req, res) => {
  try {
    const id = req.user?.id;

    if (!id || req.params.id !== id) {
      return res.status(403).json({
        success: false,
        message: "You can only access your own profile.",
      });
    }

    // Get basic user information
    const { data: storedUser, error: userError } = await req.supabase
      .from("users")
      .select("id, name, email, profile_completed")
      .eq("id", id)
      .maybeSingle();

    if (userError) {
      console.error("Get profile user lookup failed:", userError);
      return res.status(500).json({
        success: false,
        message: "Unable to load your profile.",
      });
    }

    const metadata = req.user.user_metadata || {};
    const metadataName = [metadata.first_name, metadata.last_name].filter(Boolean).join(" ")
      || metadata.full_name
      || metadata.name;
    const user = storedUser || {
      id,
      name: metadataName || req.user.name || req.user.email?.split("@")[0] || "",
      email: req.user.email || "",
      profile_completed: false,
    };

    // Get profile information
    const { data: profile, error: profileError } = await req.supabase
      .from("user_profiles")
      .select("*")
      .eq("user_id", id)
      .maybeSingle();

    if (profileError) {
      console.error("Get profile details failed:", profileError);
      return res.status(500).json({
        success: false,
        message: "Unable to load your profile.",
      });
    }

    // Convert database snake_case -> frontend camelCase
    const formattedProfile = profile
      ? {
          fullName: profile.full_name || user.name || "",
          email: user.email || "",
          phone: profile.phone || "",
          location: profile.location || "",

          currentStatus: profile.current_status || "Student",

          college: profile.college || "",
          degree: profile.degree || "",
          branch: profile.branch || "",
          graduationYear: profile.graduation_year || "",
          cgpa: profile.cgpa || "",

          company: profile.company || "",
          currentRole: profile.job_role || "",
          yearsOfExperience: profile.years_of_experience || "",

          targetRole: profile.target_role || "",
          experienceLevel: profile.experience_level || "Fresher",
          interviewType: profile.interview_type || "Mixed",
          targetCompany: profile.target_company || "",

          primaryLanguage: profile.primary_language || "Java",
          skillLevel: profile.skill_level || "Intermediate",
          skills: profile.skills || [],
          resumeFileName: profile.resume_file_name || "",
        }
      : {};

    return res.status(200).json({
      success: true,
      user: {
        ...user,
        profile: formattedProfile,
      },
    });
  } catch (err) {
    console.error("Get profile error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to load your profile.",
    });
  }
};

export const uploadProfileResume = async (req, res) => {
  const contentTypes = {
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  if (!req.file) {
    return res.status(400).json({ success: false, message: "Choose a resume file to upload." });
  }

  const extension = path.extname(req.file.originalname).toLowerCase();
  const contentType = contentTypes[extension];
  if (!contentType || (req.file.mimetype !== contentType && req.file.mimetype !== "application/octet-stream")) {
    return res.status(400).json({ success: false, message: "Only PDF, DOC and DOCX resumes are supported." });
  }

  const storagePath = `${req.user.id}/profile/${randomUUID()}${extension}`;
  const fileName = req.file.originalname.slice(0, 255);

  try {
    const { error: uploadError } = await req.supabase.storage
      .from("interview-resumes")
      .upload(storagePath, req.file.buffer, { contentType, upsert: false });

    if (uploadError) {
      console.error("Profile resume upload failed:", uploadError);
      return res.status(500).json({ success: false, message: "Unable to save your resume." });
    }

    const { data, error } = await req.supabase
      .from("user_profiles")
      .update({
        resume_storage_path: storagePath,
        resume_file_name: fileName,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", req.user.id)
      .select("resume_file_name")
      .single();

    if (error) {
      console.error("Profile resume record update failed:", error);
      const { error: cleanupError } = await req.supabase.storage
        .from("interview-resumes")
        .remove([storagePath]);
      if (cleanupError) {
        console.error("Unable to remove unlinked profile resume:", cleanupError);
      }
      return res.status(500).json({ success: false, message: "The resume was uploaded but could not be linked to your profile." });
    }

    return res.status(201).json({
      success: true,
      resume: { fileName: data.resume_file_name },
    });
  } catch (error) {
    console.error("Profile resume upload failed:", error);
    return res.status(500).json({ success: false, message: "Unable to save your resume." });
  }
};

// =====================================================
// CREATE / UPDATE PROFILE
// POST /api/profile
// =====================================================

export const upsertProfile = async (req, res) => {
  try {
    const { id: requestedId, profile } = req.body || {};
    const id = req.user?.id;

    if (!id || (requestedId && requestedId !== id)) {
      return res.status(403).json({
        success: false,
        message: "You can only update your own profile.",
      });
    }

    if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
      return res.status(400).json({
        success: false,
        message: "A valid profile is required.",
      });
    }

    const payload = {
      user_id: id,

      full_name: profile.fullName || null,
      phone: profile.phone || null,
      location: profile.location || null,

      current_status: profile.currentStatus || null,

      college: profile.college || null,
      degree: profile.degree || null,
      branch: profile.branch || null,

      graduation_year: profile.graduationYear
        ? Number(profile.graduationYear)
        : null,

      cgpa: profile.cgpa || null,

      company: profile.company || null,
      job_role: profile.currentRole || null,

      years_of_experience:
        profile.yearsOfExperience !== "" &&
        profile.yearsOfExperience != null
          ? Number(profile.yearsOfExperience)
          : null,

      target_role: profile.targetRole || null,
      experience_level: profile.experienceLevel || null,
      interview_type: profile.interviewType || null,
      target_company: profile.targetCompany || null,

      primary_language: profile.primaryLanguage || null,
      skill_level: profile.skillLevel || null,

      skills: Array.isArray(profile.skills)
        ? profile.skills
        : [],

      updated_at: new Date().toISOString(),
    };

    // Ensure a user row exists for the foreign key.
    const { data: existingUser, error: existingUserError } = await req.supabase
      .from("users")
      .select("id")
      .eq("id", id)
      .maybeSingle();

    if (existingUserError) {
      console.error("User lookup error:", existingUserError);

      return res.status(500).json({
        success: false,
        message: "Unable to save your profile.",
      });
    }

    if (!existingUser) {
      const { error: createUserError } = await req.supabase
        .from("users")
        .insert({
          id,
          name: profile.fullName || null,
          email: req.user.email || null,
          profile_completed: true,
        });

      if (createUserError) {
        console.error("User create error:", createUserError);

        return res.status(500).json({
          success: false,
          message: "Unable to save your profile.",
        });
      }
    }

    // Insert profile if it doesn't exist,
    // update it if user_id already exists
    const { data, error } = await req.supabase
      .from("user_profiles")
      .upsert(payload, {
        onConflict: "user_id",
      })
      .select()
      .single();

    if (error) {
      console.error("Profile upsert error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to save your profile.",
      });
    }

    // Optional: mark onboarding complete in users
    const { error: userUpdateError } = await req.supabase
      .from("users")
      .update({
        profile_completed: true,
      })
      .eq("id", id);

    if (userUpdateError) {
      console.error(
        "Profile completed update error:",
        userUpdateError
      );
      return res.status(500).json({
        success: false,
        message: "Your profile was saved, but its completion status could not be updated.",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Profile saved successfully",
      profile: data,
    });
  } catch (err) {
    console.error("Profile save error:", err);

    return res.status(500).json({
      success: false,
      message: "Unable to save your profile.",
    });
  }
};