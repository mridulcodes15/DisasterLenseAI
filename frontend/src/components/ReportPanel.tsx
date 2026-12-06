import React, { useState } from 'react';
import { api } from '../services/api';
import { FileText, Download, Copy, Bot, Check, ShieldCheck } from 'lucide-react';
import { ReportData } from '../types';

interface ReportPanelProps {
  /** Override how the report is produced (live mode passes the live endpoint). */
  generate?: () => Promise<ReportData>;
  /** What the report covers, shown under the title. */
  scopeLabel?: string;
}

const ReportPanel: React.FC<ReportPanelProps> = ({ generate, scopeLabel }) => {
  const [report, setReport] = useState<ReportData | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const data = await (generate ? generate() : api.generateReport());
      setReport(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate AI incident report');
      console.error(err);
    } finally {
      setGenerating(false);
    }
  };

  const formatFullReportText = (rep: ReportData): string => {
    return `=====================================================
DISASTERLENSE AI — EMERGENCY INCIDENT REPORT
Generated: ${new Date().toISOString()}
Mode: ${rep.generation_mode === 'ai' ? 'AI-written (Gemini)' : 'Automatic evidence summary'}
=====================================================

--- EXECUTIVE SUMMARY ---
${rep.summary || 'No summary available.'}

--- KEY OBSERVATIONS ---
${rep.observations && rep.observations.length > 0 ? rep.observations.map((o) => `• ${o}`).join('\n') : '• None listed.'}

--- PRIORITY ZONES & IMPACT ---
${rep.priority_zones && rep.priority_zones.length > 0 ? rep.priority_zones.map((pz) => `• ${pz}`).join('\n') : '• None listed.'}

--- UNCERTAINTIES & LIMITATIONS ---
${rep.uncertainties && rep.uncertainties.length > 0 ? rep.uncertainties.map((u) => `• ${u}`).join('\n') : '• None listed.'}

--- ACTIONABLE RECOMMENDATIONS ---
${rep.recommendations && rep.recommendations.length > 0 ? rep.recommendations.map((r) => `• ${r}`).join('\n') : '• None listed.'}

--- SOURCES & PROVENANCE ---
${rep.sources && rep.sources.length > 0 ? rep.sources.map((s) => `• ${s}`).join('\n') : '• Standard local datasets'}

=====================================================
DISCLAIMER: AI-generated decision support report.
Verify all observations independently before operational deployment.
=====================================================`;
  };

  const handleCopy = () => {
    if (!report) return;
    const text = formatFullReportText(report);
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => setError('Could not copy to clipboard; use Download instead.'));
  };

  const handleDownload = () => {
    if (!report) return;
    const text = formatFullReportText(report);
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `DisasterLense_Incident_Report_${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-col gap-4">
      {/* Action Header Card */}
      <div
        style={{
          background: 'var(--bg-surface)',
          padding: '1rem',
          borderRadius: '6px',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', color: 'var(--accent)' }}>
          <Bot size={20} />
          <h2 style={{ fontSize: '1rem', margin: 0, color: 'var(--text-primary)' }}>AI Incident Intelligence</h2>
        </div>

        <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '1.25rem', lineHeight: 1.5 }}>
          {scopeLabel
            ? `Briefing from live river, rain, alert, incident and shelter data for ${scopeLabel}.`
            : 'Synthesize satellite change extents, population exposure, infrastructure impacts, route safety, and live weather into a grounded briefing report.'}
        </p>

        <button
          className="btn btn-primary w-full"
          onClick={handleGenerate}
          disabled={generating}
          style={{ padding: '0.625rem 1rem', fontWeight: 600 }}
        >
          {generating ? (
            <>
              <span
                className="spinner"
                style={{
                  display: 'inline-block',
                  width: '14px',
                  height: '14px',
                  border: '2px solid white',
                  borderTopColor: 'transparent',
                  borderRadius: '50%',
                }}
              />
              Synthesizing Pipeline Evidence...
            </>
          ) : (
            <>
              <FileText size={16} />
              {report ? 'Regenerate Incident Report' : 'Generate Incident Report'}
            </>
          )}
        </button>
      </div>

      {report && report.generation_mode && (
        <div
          style={{
            fontSize: '0.75rem',
            padding: '0.625rem 0.875rem',
            borderRadius: '4px',
            lineHeight: 1.45,
            background: report.generation_mode === 'ai' ? 'rgba(34,197,94,0.1)' : 'rgba(234,179,8,0.1)',
            border: `1px solid ${report.generation_mode === 'ai' ? 'rgba(34,197,94,0.3)' : 'rgba(234,179,8,0.3)'}`,
            color: 'var(--text-primary)',
          }}
        >
          <strong style={{ color: report.generation_mode === 'ai' ? 'var(--risk-low)' : 'var(--risk-moderate)' }}>
            {report.generation_mode === 'ai' ? 'AI-written report' : 'Automatic summary (Gemini not used)'}
          </strong>
          {report.generation_note && (
            <div style={{ color: 'var(--text-secondary)', marginTop: '2px' }}>{report.generation_note}</div>
          )}
        </div>
      )}

      {error && (
        <div
          style={{
            color: 'var(--risk-critical)',
            fontSize: '0.8125rem',
            padding: '0.75rem 1rem',
            background: 'var(--bg-surface)',
            borderRadius: '4px',
            border: '1px solid var(--risk-critical)',
          }}
        >
          {error}
        </div>
      )}

      {/* Generated Report View */}
      {report && (
        <div
          style={{
            background: 'var(--bg-surface)',
            padding: '1rem',
            borderRadius: '6px',
            border: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent)' }}>
              Confidence: {report.confidence != null ? `${Math.round(report.confidence * 100)}%` : 'not stated'}
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                className="btn"
                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                onClick={handleCopy}
                title="Copy to Clipboard"
              >
                {copied ? <Check size={14} color="var(--risk-low)" /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                className="btn"
                style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem' }}
                onClick={handleDownload}
                title="Download .txt Report"
              >
                <Download size={14} />
                Export
              </button>
            </div>
          </div>

          {/* Report Sections */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.875rem' }}>
            {/* Summary */}
            <div style={{ background: 'var(--bg-primary)', padding: '0.75rem', borderRadius: '4px', borderLeft: '3px solid var(--accent)' }}>
              <h3 style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.375rem' }}>
                Executive Summary
              </h3>
              <p style={{ fontSize: '0.8125rem', lineHeight: 1.5, color: 'var(--text-primary)', margin: 0 }}>
                {report.summary}
              </p>
            </div>

            {/* Observations */}
            {report.observations && report.observations.length > 0 && (
              <div style={{ background: 'var(--bg-primary)', padding: '0.75rem', borderRadius: '4px' }}>
                <h3 style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.375rem' }}>
                  Key Observations
                </h3>
                <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.8125rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
                  {report.observations.map((obs, i) => (
                    <li key={i}>{obs}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Recommendations */}
            {report.recommendations && report.recommendations.length > 0 && (
              <div style={{ background: 'var(--bg-primary)', padding: '0.75rem', borderRadius: '4px', borderLeft: '3px solid var(--risk-low)' }}>
                <h3 style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', textTransform: 'uppercase', marginBottom: '0.375rem' }}>
                  Response Recommendations
                </h3>
                <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.8125rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
                  {report.recommendations.map((rec, i) => (
                    <li key={i}>{rec}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Uncertainties */}
            {report.uncertainties && report.uncertainties.length > 0 && (
              <div style={{ background: 'rgba(234, 179, 8, 0.1)', padding: '0.75rem', borderRadius: '4px', border: '1px solid rgba(234, 179, 8, 0.2)' }}>
                <h3 style={{ fontSize: '0.75rem', color: 'var(--risk-moderate)', textTransform: 'uppercase', marginBottom: '0.375rem' }}>
                  Uncertainties & Data Limitations
                </h3>
                <ul style={{ margin: 0, paddingLeft: '1.25rem', fontSize: '0.75rem', lineHeight: 1.5, color: 'var(--text-primary)' }}>
                  {report.uncertainties.map((unc, i) => (
                    <li key={i}>{unc}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div
            style={{
              fontSize: '0.6875rem',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '0.375rem',
              background: 'var(--bg-primary)',
              padding: '0.5rem 0.75rem',
              borderRadius: '4px',
            }}
          >
            <ShieldCheck size={14} style={{ marginTop: '2px', flexShrink: 0, color: 'var(--accent)' }} />
            <span>
              <strong>Operational Caution:</strong> This incident report is generated for decision support. Field verification is required prior to deployment.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

export default ReportPanel;
