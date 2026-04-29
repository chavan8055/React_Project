import supabase from "../config/supabase.js";

class SummaryService {
  async getSummaryForReport(reportId) {
    const { data: summary, error } = await supabase
      .from("summaries")
      .select("*")
      .eq("report_id", reportId)
      .single();

    if (error) {
      if (error.code === "PGRST116") {
        const err = new Error("Summary not found");
        err.statusCode = 404;
        throw err;
      }
      throw new Error(`Failed to fetch summary: ${error.message}`);
    }

    return summary;
  }
}

export default new SummaryService();
