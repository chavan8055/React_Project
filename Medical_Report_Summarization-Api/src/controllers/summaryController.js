import summaryService from "../services/summaryService.js";
import asyncHandler from "../utils/asyncHandler.js";
import { sendSuccess } from "../utils/apiResponse.js";
import supabase from "../config/supabase.js";

export const getSummary = asyncHandler(async (req, res) => {
  const reportId = req.params.reportId;
  const userId = req.user.id;

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", userId)
    .single();

  if (profile?.role === "doctor") {
    const { data: share } = await supabase
      .from("report_shares")
      .select("id")
      .eq("report_id", reportId)
      .eq("doctor_id", userId)
      .maybeSingle();

    if (!share) {
      return res.status(403).json({ error: "You do not have access to this report." });
    }
  } else if (profile?.role === "patient") {
    const { data: report } = await supabase
      .from("reports")
      .select("id")
      .eq("id", reportId)
      .eq("patient_id", userId)
      .maybeSingle();
      
    if (!report) {
      return res.status(403).json({ error: "You do not have access to this report." });
    }
  }

  const summary = await summaryService.getSummaryForReport(reportId);

  return sendSuccess(res, summary, "Summary fetched successfully", 200);
});
