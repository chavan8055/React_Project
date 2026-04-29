import { GoogleGenAI } from "@google/genai";
import supabase from "../config/supabase.js";
import path from "path";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.warn("GEMINI_API_KEY environment variable is not set.");
}

const genAI = new GoogleGenAI({ apiKey: apiKey || "placeholder" });

const systemPrompt = `You are a clinical report analyst. Analyze the provided medical report 
and return ONLY a valid JSON object with no extra text, no markdown, 
no code fences. Use this exact structure:
{
  "report_type": "type of report e.g. Blood Test, MRI Report, Prescription, Discharge Summary",
  "patient_name": "extracted from report or Unknown",
  "report_date": "extracted from report or Unknown",
  "summary": "2-3 sentence plain english summary of the overall report",
  "critical_flags": [
    {
      "metric": "metric name",
      "value": "exact value as written in report",
      "unit": "unit",
      "status": "HIGH or LOW or ABNORMAL",
      "note": "brief clinical note explaining why this is flagged"
    }
  ],
  "all_findings": [
    {
      "category": "e.g. Hematology, Biochemistry, Vitals, Radiology",
      "metrics": [
        {
          "name": "metric name",
          "value": "exact value as written in report",
          "unit": "unit or empty string",
          "reference_range": "reference range if present in report or empty string",
          "is_abnormal": true or false
        }
      ]
    }
  ],
  "report_status": "Final or Interim or Partial — extracted from report",
  "pending_results": ["list of tests that are marked as results to follow or blank"],
  "doctor_recommendation": "any follow-up or recommendation found in the report or empty string"
}
Do not estimate or modify any numerical values. Extract them exactly as they appear.`;

export const processReport = async (reportId, fileUrl, fileName) => {
  try {
    console.log(
      `[GeminiService] Starting processing for reportId: ${reportId}`,
    );

    // Download file from Supabase Storage
    const { data: fileData, error: downloadError } = await supabase.storage
      .from("medical-docs")
      .download(fileUrl);

    if (downloadError) {
      throw new Error(
        `Failed to download file from Supabase: ${downloadError.message}`,
      );
    }

    const arrayBuffer = await fileData.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const base64Data = buffer.toString("base64");

    // Detect mime type from file extension
    const ext = path.extname(fileName).toLowerCase();
    let mimeType = "application/pdf";
    if (ext === ".jpg" || ext === ".jpeg") mimeType = "image/jpeg";
    else if (ext === ".png") mimeType = "image/png";

    console.log(
      `[GeminiService] Sending to Gemini for reportId: ${reportId}`,
    );

    // Correct new SDK usage — single generateContent call
    const result = await genAI.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Analyze this medical report according to your system instructions.",
            },
            { inlineData: { data: base64Data, mimeType } },
          ],
        },
      ],
      config: {
        systemInstruction: systemPrompt,
        responseMimeType: "application/json",
      },
    });

    const responseText = result.text;

    console.log(
      `[GeminiService] Received response for reportId: ${reportId}`,
    );

    // Parse JSON response
    let summaryJson;
    try {
      summaryJson = JSON.parse(responseText.trim());
    } catch {
      const clean = responseText
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();
      try {
        summaryJson = JSON.parse(clean);
      } catch {
        const match = responseText.match(/\{[\s\S]*\}/);
        if (match) {
          summaryJson = JSON.parse(match[0]);
        } else {
          console.error("Raw Gemini response:", responseText);
          throw new Error(
            "Could not locate a valid JSON object in the Gemini response.",
          );
        }
      }
    }

    console.log(
      `[GeminiService] Final JSON for reportId ${reportId}:`,
      JSON.stringify(summaryJson, null, 2),
    );

    // Insert summary into database
    const { error: summaryError } = await supabase
      .from("summaries")
      .insert([{ report_id: reportId, summary_json: summaryJson }]);

    if (summaryError)
      throw new Error(`Failed to insert summary: ${summaryError.message}`);

    // Update report status to done
    const { error: updateError } = await supabase
      .from("reports")
      .update({ status: "done" })
      .eq("id", reportId);

    if (updateError)
      throw new Error(
        `Failed to update report status: ${updateError.message}`,
      );

    console.log(
      `[GeminiService] Successfully processed reportId: ${reportId}`,
    );
  } catch (error) {
    console.error(
      `[GeminiService] Failed to process reportId: ${reportId}`,
      error,
    );
    await supabase
      .from("reports")
      .update({ status: "failed" })
      .eq("id", reportId);
  }
};
