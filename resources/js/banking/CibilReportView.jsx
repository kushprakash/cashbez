import React, { useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { toast } from 'react-toastify';

/**
 * Safely extract Equifax CIBIL report details from API response.
 */
export const extractCibilReport = (raw) => {
    if (!raw) return null;
    let parsed = raw;
    if (typeof raw === 'string') {
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
    }

    const reportRoot =
        parsed?.cibilReport?.data?.cCRResponse?.cIRReportDataLst?.[0] ||
        parsed?.data?.cCRResponse?.cIRReportDataLst?.[0] ||
        parsed?.cCRResponse?.cIRReportDataLst?.[0] ||
        null;

    const reportData = reportRoot?.cIRReportData || null;
    const scoreObj =
        reportData?.scoreDetails?.[0] ||
        parsed?.cibilReport?.data?.scoreDetails?.[0] ||
        null;

    const rawScore =
        scoreObj?.value ??
        scoreObj?.score ??
        parsed?.score ??
        parsed?.cibil_score ??
        null;
    const score =
        rawScore !== null &&
        rawScore !== undefined &&
        rawScore !== '' &&
        !Number.isNaN(Number(rawScore))
            ? Number(rawScore)
            : null;

    const personalInfo = reportData?.iDAndContactInfo?.personalInfo || {};
    const panList = reportData?.iDAndContactInfo?.identityInfo?.pANId || [];
    const phoneList = reportData?.iDAndContactInfo?.phoneInfo || [];
    const emailList = reportData?.iDAndContactInfo?.emailAddressInfo || [];
    const addressList = reportData?.iDAndContactInfo?.addressInfo || [];
    const accountSummary = reportData?.retailAccountsSummary || null;
    const accountDetails = Array.isArray(reportData?.retailAccountDetails)
        ? reportData.retailAccountDetails
        : [];
    const enquirySummary = reportData?.enquirySummary || null;
    const enquiryDetails = Array.isArray(reportData?.enquiries)
        ? reportData.enquiries
        : Array.isArray(reportData?.enquiryDetails)
        ? reportData.enquiryDetails
        : [];
    const scoringElements = Array.isArray(scoreObj?.scoringElements)
        ? scoreObj.scoringElements
        : [];

    const errorDesc =
        reportRoot?.error?.errorDesc ||
        parsed?.cibilReport?.message ||
        null;

    return {
        raw: parsed,
        score,
        scoreName: scoreObj?.name || 'Equifax Risk Score',
        scoringElements,
        personalInfo,
        pan: panList?.[0]?.idNumber || null,
        phone: phoneList?.[0]?.number || null,
        email: emailList?.[0]?.emailAddress || null,
        address: addressList?.[0]?.address || null,
        accountSummary,
        accountDetails,
        enquirySummary,
        enquiryDetails,
        errorDesc,
    };
};

/**
 * Score rating metadata matching the 4-band gauge:
 * 300-550 POOR | 550-650 AVERAGE | 650-750 GOOD | 750-900 EXCELLENT
 */
export const getScoreMeta = (score) => {
    if (score === null || score === undefined) {
        return {
            label: 'N/A',
            color: 'secondary',
            hex: '#6c757d',
            desc: 'Score unavailable',
        };
    }
    if (score >= 750) {
        return {
            label: 'EXCELLENT',
            color: 'success',
            hex: '#009640',
            desc: 'High loan & credit approval probability',
        };
    }
    if (score >= 650) {
        return {
            label: 'GOOD',
            color: 'info',
            hex: '#9ea811',
            desc: 'Favorable credit profile',
        };
    }
    if (score >= 550) {
        return {
            label: 'AVERAGE',
            color: 'warning',
            hex: '#f39200',
            desc: 'Moderate credit risk; scope for improvement',
        };
    }
    return {
        label: 'POOR',
        color: 'danger',
        hex: '#e31e24',
        desc: 'High risk; needs credit improvement',
    };
};

/**
 * Convert a 300-900 score into a needle angle (180 deg left -> 0 deg right)
 * mapped across 4 equal 45-degree segments matching the gauge visual.
 */
const scoreToAngleDeg = (score) => {
    if (score === null || score === undefined || Number.isNaN(Number(score))) {
        return 90;
    }
    const clamped = Math.max(300, Math.min(900, Number(score)));
    if (clamped <= 550) {
        return 180 - ((clamped - 300) / 250) * 45;
    }
    if (clamped <= 650) {
        return 135 - ((clamped - 550) / 100) * 45;
    }
    if (clamped <= 750) {
        return 90 - ((clamped - 650) / 100) * 45;
    }
    return 45 - ((clamped - 750) / 150) * 45;
};

const polarToCartesian = (cx, cy, r, angleDeg) => {
    const rad = (angleDeg * Math.PI) / 180;
    return {
        x: cx + r * Math.cos(rad),
        y: cy - r * Math.sin(rad),
    };
};

const createDonutArcPath = (cx, cy, rOuter, rInner, startDeg, endDeg) => {
    const p1 = polarToCartesian(cx, cy, rOuter, startDeg);
    const p2 = polarToCartesian(cx, cy, rOuter, endDeg);
    const p3 = polarToCartesian(cx, cy, rInner, endDeg);
    const p4 = polarToCartesian(cx, cy, rInner, startDeg);
    return [
        `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
        `A ${rOuter} ${rOuter} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
        `A ${rInner} ${rInner} 0 0 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
        'Z',
    ].join(' ');
};

/**
 * Semi-circle CIBIL Score Gauge Chart matching the 4-segment reference design:
 * POOR (300-550), AVERAGE (550-650), GOOD (650-750), EXCELLENT (750-900)
 */
export const CibilScoreGauge = ({ score }) => {
    const cx = 220;
    const cy = 205;
    const rOuter = 190;
    const rInner = 82;
    const gap = 1.4;

    const segments = [
        {
            label: 'POOR',
            range: '300 - 550',
            color: '#e31e24',
            start: 180,
            end: 135 + gap,
            mid: 157.5,
        },
        {
            label: 'AVERAGE',
            range: '550 - 650',
            color: '#f39200',
            start: 135 - gap,
            end: 90 + gap,
            mid: 112.5,
        },
        {
            label: 'GOOD',
            range: '650 - 750',
            color: '#9ea811',
            start: 90 - gap,
            end: 45 + gap,
            mid: 67.5,
        },
        {
            label: 'EXCELLENT',
            range: '750 - 900',
            color: '#009640',
            start: 45 - gap,
            end: 0,
            mid: 22.5,
        },
    ];

    const needleAngle = scoreToAngleDeg(score);
    // Needle rotation relative to pointing straight up (90 deg)
    const needleRotation = 90 - needleAngle;
    const scoreMeta = getScoreMeta(score);

    return (
        <div className="text-center">
            <svg
                viewBox="0 0 440 235"
                className="w-100"
                style={{ maxWidth: '380px', height: 'auto' }}
                role="img"
                aria-label={`CIBIL Score Gauge ${score ?? 'N/A'}`}
            >
                {segments.map((seg) => {
                    const labelPos = polarToCartesian(cx, cy, 150, seg.mid);
                    const rangePos = polarToCartesian(cx, cy, 118, seg.mid);
                    const textRotation = 90 - seg.mid;
                    return (
                        <g key={seg.label}>
                            <path
                                d={createDonutArcPath(cx, cy, rOuter, rInner, seg.start, seg.end)}
                                fill={seg.color}
                            />
                            <text
                                x={labelPos.x}
                                y={labelPos.y}
                                fill="#ffffff"
                                fontSize="16"
                                fontWeight="800"
                                textAnchor="middle"
                                dominantBaseline="middle"
                                transform={`rotate(${textRotation}, ${labelPos.x}, ${labelPos.y})`}
                            >
                                {seg.label}
                            </text>
                            <text
                                x={rangePos.x}
                                y={rangePos.y}
                                fill="#ffffff"
                                fontSize="13.5"
                                fontWeight="600"
                                textAnchor="middle"
                                dominantBaseline="middle"
                                transform={`rotate(${textRotation}, ${rangePos.x}, ${rangePos.y})`}
                            >
                                {seg.range}
                            </text>
                        </g>
                    );
                })}

                {/* Needle */}
                <g transform={`rotate(${needleRotation}, ${cx}, ${cy})`}>
                    <path
                        d={`M ${cx - 15} ${cy} L ${cx - 3} ${cy - 122} L ${cx} ${cy - 134} L ${cx + 3} ${cy - 122} L ${cx + 15} ${cy} A 15 15 0 1 1 ${cx - 15} ${cy} Z`}
                        fill="#1f1f1f"
                    />
                    <circle
                        cx={cx}
                        cy={cy}
                        r="18"
                        fill="#1f1f1f"
                        stroke="#ffffff"
                        strokeWidth="2.5"
                    />
                    <circle
                        cx={cx}
                        cy={cy}
                        r="8.5"
                        fill="#1f1f1f"
                        stroke="#ffffff"
                        strokeWidth="2"
                    />
                </g>
            </svg>

            <div className="mt-1">
                <div className="d-inline-flex align-items-center gap-2 px-3 py-1 rounded-pill bg-light border">
                    <span className="text-muted small fw-semibold">YOUR SCORE:</span>
                    <span className="fs-3 fw-bold" style={{ color: scoreMeta.hex }}>
                        {score !== null && score !== undefined ? score : '--'}
                    </span>
                    <span
                        className="badge text-white"
                        style={{ backgroundColor: scoreMeta.hex }}
                    >
                        {scoreMeta.label}
                    </span>
                </div>
                <p className="text-muted small mt-1 mb-0">{scoreMeta.desc}</p>
            </div>
        </div>
    );
};

/**
 * Multi-page A4 PDF export using html2canvas + jsPDF.
 */
export const downloadCibilReportPdf = async (element, fileName = 'CIBIL-Report.pdf') => {
    if (!element) {
        toast.error('Report container not ready for PDF export.');
        return;
    }

    const canvas = await html2canvas(element, {
        scale: 2,
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        windowWidth: element.scrollWidth || 1100,
    });

    const imgData = canvas.toDataURL('image/png');
    const pdf = new jsPDF('p', 'mm', 'a4');
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const imgWidth = pageWidth - margin * 2;
    const imgHeight = (canvas.height * imgWidth) / canvas.width;

    let heightLeft = imgHeight;
    let position = margin;

    pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
    heightLeft -= pageHeight - margin * 2;

    while (heightLeft > 0) {
        position = heightLeft - imgHeight + margin;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', margin, position, imgWidth, imgHeight);
        heightLeft -= pageHeight - margin * 2;
    }

    pdf.save(fileName);
};

const CibilReportView = ({ reportPayload, applicantInfo, showActions = true }) => {
    const [showRaw, setShowRaw] = useState(false);
    const [downloading, setDownloading] = useState(false);
    const reportRef = useRef(null);
    const report = useMemo(() => extractCibilReport(reportPayload), [reportPayload]);

    if (!report) {
        return (
            <div className="alert alert-warning mb-0">
                Report data is not available in a readable format.
            </div>
        );
    }

    const applicantName =
        report.personalInfo?.name?.fullName ||
        applicantInfo?.full_name ||
        applicantInfo?.name ||
        'Applicant';
    const panNumber = report.pan || applicantInfo?.pan || '-';
    const txnId = applicantInfo?.txnid || '-';

    const handleDownload = async () => {
        try {
            setDownloading(true);
            toast.info('Generating CIBIL Report PDF...');
            const safePan = String(panNumber).replace(/[^A-Za-z0-9_-]/g, '');
            const safeTxn = String(txnId).replace(/[^A-Za-z0-9_-]/g, '');
            await downloadCibilReportPdf(
                reportRef.current,
                `CIBIL-Report-${safePan || 'PAN'}-${safeTxn || Date.now()}.pdf`
            );
            toast.success('CIBIL Report PDF downloaded!');
        } catch (err) {
            console.error('PDF export failed:', err);
            toast.error('Failed to generate PDF.');
        } finally {
            setDownloading(false);
        }
    };

    return (
        <div className="cibil-report-wrapper">
            {showActions && (
                <div
                    className="d-flex justify-content-end align-items-center gap-2 mb-3 flex-wrap"
                    data-html2canvas-ignore="true"
                >
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary"
                        onClick={() => setShowRaw((v) => !v)}
                    >
                        {showRaw ? 'Hide Raw JSON' : 'View Raw JSON'}
                    </button>
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => window.print()}
                    >
                        <i className="bx bx-printer me-1"></i>Print Report
                    </button>
                    <button
                        type="button"
                        className="btn btn-sm btn-success fw-semibold"
                        onClick={handleDownload}
                        disabled={downloading}
                    >
                        {downloading ? (
                            <>
                                <span className="spinner-border spinner-border-sm me-1"></span>
                                Generating PDF...
                            </>
                        ) : (
                            <>
                                <i className="bx bx-download me-1"></i>Download PDF
                            </>
                        )}
                    </button>
                </div>
            )}

            {/* Printable & PDF Export Container */}
            <div ref={reportRef} className="bg-white p-3 p-md-4 rounded-3 border shadow-sm">
                {/* Report Header */}
                <div className="d-flex justify-content-between align-items-center border-bottom pb-3 mb-4 flex-wrap gap-2">
                    <div>
                        <h4 className="fw-bold text-dark mb-1">CIBIL Credit Information Report</h4>
                        <span className="text-muted small">{report.scoreName}</span>
                    </div>
                    <div className="text-md-end small">
                        <div>
                            <span className="text-muted">Txn ID:</span>{' '}
                            <strong className="text-dark">{txnId}</strong>
                        </div>
                        <div>
                            <span className="text-muted">Generated On:</span>{' '}
                            <strong className="text-dark">
                                {applicantInfo?.created_at
                                    ? new Date(applicantInfo.created_at).toLocaleString('en-IN')
                                    : new Date().toLocaleString('en-IN')}
                            </strong>
                        </div>
                    </div>
                </div>

                {/* Gauge Chart + Applicant Info */}
                <div className="row align-items-center g-4 mb-4">
                    <div className="col-lg-5 text-center">
                        <CibilScoreGauge score={report.score} />
                    </div>

                    <div className="col-lg-7">
                        <div className="card border bg-light-subtle h-100">
                            <div className="card-header bg-white fw-bold">
                                Applicant & KYC Summary
                            </div>
                            <div className="card-body">
                                <div className="row g-2 small">
                                    <div className="col-sm-6">
                                        <div className="p-2 bg-light rounded">
                                            <span className="text-muted d-block">Full Name</span>
                                            <span className="fw-bold text-dark">{applicantName}</span>
                                        </div>
                                    </div>
                                    <div className="col-sm-6">
                                        <div className="p-2 bg-light rounded">
                                            <span className="text-muted d-block">PAN Number</span>
                                            <span className="fw-bold text-dark">{panNumber}</span>
                                        </div>
                                    </div>
                                    <div className="col-sm-6">
                                        <div className="p-2 bg-light rounded">
                                            <span className="text-muted d-block">Mobile</span>
                                            <span className="fw-semibold text-dark">
                                                {report.phone || applicantInfo?.mobile || '-'}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="col-sm-6">
                                        <div className="p-2 bg-light rounded">
                                            <span className="text-muted d-block">Date of Birth</span>
                                            <span className="fw-semibold text-dark">
                                                {report.personalInfo?.dateOfBirth ||
                                                    applicantInfo?.dob ||
                                                    '-'}
                                            </span>
                                        </div>
                                    </div>
                                    {report.email && (
                                        <div className="col-sm-6">
                                            <div className="p-2 bg-light rounded">
                                                <span className="text-muted d-block">Email</span>
                                                <span className="fw-semibold text-dark">
                                                    {report.email}
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                    {applicantInfo?.pincode && (
                                        <div className="col-sm-6">
                                            <div className="p-2 bg-light rounded">
                                                <span className="text-muted d-block">Pincode</span>
                                                <span className="fw-semibold text-dark">
                                                    {applicantInfo.pincode}
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                    {(report.address || applicantInfo?.address) && (
                                        <div className="col-12">
                                            <div className="p-2 bg-light rounded">
                                                <span className="text-muted d-block">Address</span>
                                                <span className="fw-semibold text-dark">
                                                    {report.address || applicantInfo?.address}
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Accounts & Enquiry Summary */}
                {(report.accountSummary || report.enquirySummary) && (
                    <div className="row g-3 mb-4">
                        {report.accountSummary && (
                            <div className="col-md-8">
                                <div className="card border h-100">
                                    <div className="card-header bg-light fw-bold">
                                        Retail Accounts Summary
                                    </div>
                                    <div className="card-body">
                                        <div className="row g-2 text-center">
                                            <div className="col-6 col-sm-3">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-5 fw-bold text-primary">
                                                        {report.accountSummary.noOfAccounts ?? '-'}
                                                    </div>
                                                    <div className="small text-muted">Total Accounts</div>
                                                </div>
                                            </div>
                                            <div className="col-6 col-sm-3">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-5 fw-bold text-success">
                                                        {report.accountSummary.noOfActiveAccounts ?? '-'}
                                                    </div>
                                                    <div className="small text-muted">Active</div>
                                                </div>
                                            </div>
                                            <div className="col-6 col-sm-3">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-5 fw-bold text-danger">
                                                        {report.accountSummary.noOfPastDueAccounts ?? '-'}
                                                    </div>
                                                    <div className="small text-muted">Past Due</div>
                                                </div>
                                            </div>
                                            <div className="col-6 col-sm-3">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-6 fw-bold text-dark">
                                                        ₹{report.accountSummary.totalBalanceAmount ?? '0'}
                                                    </div>
                                                    <div className="small text-muted">Total Balance</div>
                                                </div>
                                            </div>
                                            {report.accountSummary.totalSanctionAmount !== undefined && (
                                                <div className="col-6 col-sm-4">
                                                    <div className="p-2 bg-light rounded">
                                                        <div className="fw-bold text-dark">
                                                            ₹{report.accountSummary.totalSanctionAmount}
                                                        </div>
                                                        <div className="small text-muted">Sanctioned</div>
                                                    </div>
                                                </div>
                                            )}
                                            {report.accountSummary.totalHighCredit !== undefined && (
                                                <div className="col-6 col-sm-4">
                                                    <div className="p-2 bg-light rounded">
                                                        <div className="fw-bold text-dark">
                                                            ₹{report.accountSummary.totalHighCredit}
                                                        </div>
                                                        <div className="small text-muted">High Credit</div>
                                                    </div>
                                                </div>
                                            )}
                                            {report.accountSummary.oldestAccount !== undefined && (
                                                <div className="col-6 col-sm-4">
                                                    <div className="p-2 bg-light rounded">
                                                        <div className="fw-bold text-dark">
                                                            {report.accountSummary.oldestAccount}
                                                        </div>
                                                        <div className="small text-muted">Oldest Account</div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {report.enquirySummary && (
                            <div className="col-md-4">
                                <div className="card border h-100">
                                    <div className="card-header bg-light fw-bold">
                                        Enquiry Summary
                                    </div>
                                    <div className="card-body">
                                        <div className="row g-2 text-center">
                                            <div className="col-4">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-5 fw-bold text-dark">
                                                        {report.enquirySummary.total ?? '-'}
                                                    </div>
                                                    <div className="small text-muted">Total</div>
                                                </div>
                                            </div>
                                            <div className="col-4">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-5 fw-bold text-info">
                                                        {report.enquirySummary.past30Days ?? '-'}
                                                    </div>
                                                    <div className="small text-muted">30 Days</div>
                                                </div>
                                            </div>
                                            <div className="col-4">
                                                <div className="p-2 bg-light rounded">
                                                    <div className="fs-5 fw-bold text-primary">
                                                        {report.enquirySummary.past12Months ?? '-'}
                                                    </div>
                                                    <div className="small text-muted">12 Mos</div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Scoring Factors */}
                {report.scoringElements.length > 0 && (
                    <div className="card border mb-4">
                        <div className="card-header bg-light fw-bold">Key Score Factors</div>
                        <div className="card-body py-2">
                            <ul className="list-group list-group-flush small">
                                {report.scoringElements.map((el, idx) => (
                                    <li key={idx} className="list-group-item px-0">
                                        <span className="fw-semibold">
                                            {el.code || `Factor ${idx + 1}`}:
                                        </span>{' '}
                                        {el.description || '-'}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                )}

                {/* Retail Account Details Table */}
                {report.accountDetails.length > 0 && (
                    <div className="card border mb-4">
                        <div className="card-header bg-light fw-bold">
                            Credit Accounts ({report.accountDetails.length})
                        </div>
                        <div className="table-responsive">
                            <table className="table table-sm table-bordered table-hover mb-0 align-middle">
                                <thead className="table-light">
                                    <tr>
                                        <th>Institution</th>
                                        <th>Account Type</th>
                                        <th>Ownership</th>
                                        <th>Opened</th>
                                        <th>Sanctioned</th>
                                        <th>Balance</th>
                                        <th>Past Due</th>
                                        <th>Status</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.accountDetails.map((acc, idx) => (
                                        <tr key={idx}>
                                            <td className="fw-medium">{acc.institution || '-'}</td>
                                            <td>{acc.accountType || '-'}</td>
                                            <td>{acc.ownershipType || '-'}</td>
                                            <td>{acc.dateOpened || '-'}</td>
                                            <td>₹{acc.sanctionAmount ?? acc.highCredit ?? '-'}</td>
                                            <td>₹{acc.balance ?? '0'}</td>
                                            <td>₹{acc.pastDueAmount ?? '0'}</td>
                                            <td>
                                                <span
                                                    className={`badge ${
                                                        String(acc.open).toLowerCase() === 'yes'
                                                            ? 'bg-success'
                                                            : 'bg-secondary'
                                                    }`}
                                                >
                                                    {acc.accountStatus ||
                                                        (String(acc.open).toLowerCase() === 'yes'
                                                            ? 'Open'
                                                            : 'Closed')}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Recent Enquiries Table */}
                {report.enquiryDetails.length > 0 && (
                    <div className="card border mb-0">
                        <div className="card-header bg-light fw-bold">
                            Recent Credit Enquiries ({report.enquiryDetails.length})
                        </div>
                        <div className="table-responsive">
                            <table className="table table-sm table-bordered mb-0 align-middle">
                                <thead className="table-light">
                                    <tr>
                                        <th>Date</th>
                                        <th>Institution</th>
                                        <th>Purpose</th>
                                        <th>Amount</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {report.enquiryDetails.map((enq, idx) => (
                                        <tr key={idx}>
                                            <td>{enq.date || '-'}</td>
                                            <td>{enq.institution || '-'}</td>
                                            <td>{enq.requestPurpose || enq.purpose || '-'}</td>
                                            <td>{enq.amount ? `₹${enq.amount}` : '-'}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {showRaw && (
                <div className="card border-0 shadow-sm mt-3" data-html2canvas-ignore="true">
                    <div className="card-header bg-dark text-white small fw-semibold">
                        Raw API Response
                    </div>
                    <div className="card-body bg-light p-3">
                        <pre className="mb-0 small" style={{ maxHeight: '350px', overflow: 'auto' }}>
                            {JSON.stringify(report.raw, null, 2)}
                        </pre>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CibilReportView;
