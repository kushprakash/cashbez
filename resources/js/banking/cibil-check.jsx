import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Pageheader from '../layouts/Pageheader';
import ApiService from '../core/services/ApiService';
import MpinModal from '../components/MpinModal';
import CibilReportView, {
    extractCibilReport,
    getScoreMeta,
    downloadCibilReportPdf,
} from './CibilReportView';
import { toast } from 'react-toastify';

const CIBIL_FEE = 100;

const CibilCheck = () => {
    const apiService = ApiService();
    const navigate = useNavigate();

    const [accounts, setAccounts] = useState([]);
    const [selectedAccountId, setSelectedAccountId] = useState('');
    const [formData, setFormData] = useState({
        name: '',
        mobile: '',
        pan: '',
        dob: '',
        gender: 'male',
        pincode: '',
        address: '',
    });
    const [errors, setErrors] = useState({});
    const [showMpinModal, setShowMpinModal] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [pendingTxnId, setPendingTxnId] = useState('');

    // History state
    const [historyList, setHistoryList] = useState([]);
    const [historyLoading, setHistoryLoading] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // Direct PDF download from list
    const [downloadingId, setDownloadingId] = useState(null);
    const [pdfRenderItem, setPdfRenderItem] = useState(null);
    const hiddenPdfRef = useRef(null);

    useEffect(() => {
        fetchAccounts();
        fetchCibilHistory();
    }, []);

    const fetchAccounts = async () => {
        try {
            const response = await apiService.vGet('/api/accounts');
            if (response?.data?.status === 1) {
                const accs = response.data.data?.accounts || [];
                setAccounts(accs);
                const preferred =
                    accs.find(
                        (acc) =>
                            acc.primary_status === 0 ||
                            acc.primary_status === false ||
                            acc.primary_status === '0' ||
                            acc.is_primary === false
                    ) || accs[0];
                if (preferred) {
                    setSelectedAccountId(String(preferred.id));
                }
            }
        } catch (err) {
            console.error('Failed to fetch accounts:', err);
        }
    };

    const fetchCibilHistory = async () => {
        try {
            setHistoryLoading(true);
            const response = await apiService.vGet('/api/v2/cibil-check-list');
            if (response?.data?.status === 1) {
                setHistoryList(response.data.data || []);
            }
        } catch (err) {
            console.error('Failed to fetch CIBIL history:', err);
        } finally {
            setHistoryLoading(false);
        }
    };

    const handleChange = (e) => {
        const { name, value } = e.target;
        let nextVal = value;
        if (name === 'pan') {
            nextVal = value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
        } else if (name === 'mobile') {
            nextVal = value.replace(/\D/g, '').slice(0, 10);
        } else if (name === 'pincode') {
            nextVal = value.replace(/\D/g, '').slice(0, 6);
        }
        setFormData((prev) => ({ ...prev, [name]: nextVal }));
        if (errors[name]) {
            setErrors((prev) => ({ ...prev, [name]: '' }));
        }
    };

    const validateForm = () => {
        const nextErrors = {};
        if (!selectedAccountId) nextErrors.account_id = 'Please select a wallet/account.';
        if (!formData.name.trim()) nextErrors.name = 'Full name is required.';
        if (!/^[6-9]\d{9}$/.test(formData.mobile)) {
            nextErrors.mobile = 'Enter a valid 10-digit mobile number.';
        }
        if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(formData.pan)) {
            nextErrors.pan = 'Enter a valid 10-character PAN (e.g. ABCDE1234F).';
        }
        if (!formData.dob) nextErrors.dob = 'Date of birth is required.';
        if (!formData.gender) nextErrors.gender = 'Gender is required.';
        if (!/^\d{6}$/.test(formData.pincode)) {
            nextErrors.pincode = 'Enter a valid 6-digit pincode.';
        }
        if (!formData.address.trim()) nextErrors.address = 'Address is required.';

        setErrors(nextErrors);
        return Object.keys(nextErrors).length === 0;
    };

    const handleFormSubmit = (e) => {
        e.preventDefault();
        if (!validateForm()) {
            toast.error('Please fill all required fields correctly.');
            return;
        }
        const txnid = `CIBIL${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
        setPendingTxnId(txnid);
        setShowMpinModal(true);
    };

    const handleMpinConfirm = async (mpin) => {
        try {
            setSubmitting(true);
            const payload = {
                ...formData,
                txnid: pendingTxnId,
                account_id: selectedAccountId,
                mpin,
            };

            const response = await apiService.vPost('/api/v2/cibil-check', payload);
            const resData = response?.data;

            if (resData?.status === 1) {
                toast.success(resData.message || 'CIBIL check completed! Redirecting to report...');
                setShowMpinModal(false);
                navigate(`/banking/cibil-report/${pendingTxnId}`, {
                    state: {
                        applicant: {
                            ...formData,
                            full_name: formData.name,
                            txnid: pendingTxnId,
                            created_at: new Date().toISOString(),
                        },
                        report: resData.data,
                    },
                });
            } else {
                toast.error(resData?.message || 'CIBIL check failed.');
                setShowMpinModal(false);
                fetchCibilHistory();
                fetchAccounts();
            }
        } catch (err) {
            const errData = err?.response?.data;
            if (errData?.errors) {
                const firstErr = Object.values(errData.errors).flat()[0];
                toast.error(firstErr || errData.message || 'Validation failed');
            } else {
                toast.error(errData?.message || 'Failed to process CIBIL check.');
            }
            setShowMpinModal(false);
        } finally {
            setSubmitting(false);
        }
    };

    const handleDirectDownload = (item) => {
        if (!item?.response) {
            toast.warning('Report data is not available for this record.');
            return;
        }
        setDownloadingId(item.id || item.txnid);
        setPdfRenderItem(item);
        toast.info('Downloading CIBIL Report PDF...');

        setTimeout(async () => {
            try {
                const safePan = String(item.pan || 'PAN').replace(/[^A-Za-z0-9_-]/g, '');
                const safeTxn = String(item.txnid || Date.now()).replace(/[^A-Za-z0-9_-]/g, '');
                await downloadCibilReportPdf(
                    hiddenPdfRef.current,
                    `CIBIL-Report-${safePan}-${safeTxn}.pdf`
                );
                toast.success('CIBIL Report downloaded!');
            } catch (err) {
                console.error('Direct PDF download failed:', err);
                toast.error('Failed to download CIBIL Report.');
            } finally {
                setDownloadingId(null);
                setPdfRenderItem(null);
            }
        }, 250);
    };

    const handleViewReport = (item) => {
        navigate(`/banking/cibil-report/${item.txnid}`, {
            state: {
                applicant: item,
                report: item.response,
            },
        });
    };

    const selectedAccount = useMemo(
        () => accounts.find((a) => String(a.id) === String(selectedAccountId)),
        [accounts, selectedAccountId]
    );

    const filteredHistory = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        if (!q) return historyList;
        return historyList.filter(
            (item) =>
                (item.full_name || '').toLowerCase().includes(q) ||
                (item.pan || '').toLowerCase().includes(q) ||
                (item.mobile || '').toLowerCase().includes(q) ||
                (item.txnid || '').toLowerCase().includes(q)
        );
    }, [historyList, searchQuery]);

    return (
        <div className="container-fluid">
            <Pageheader
                mainheading="CIBIL Score Check"
                parentfolder="Banking"
                activepage="CIBIL Check"
                buttons={
                    <span className="badge bg-light text-dark border px-3 py-2">
                        Fee per check: <strong className="text-primary">₹{CIBIL_FEE}</strong>
                    </span>
                }
            />

            <div className="row g-3">
                {/* CIBIL Check Form */}
                <div className="col-lg-5">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-header bg-white py-3">
                            <h5 className="mb-0 fw-bold">Check New CIBIL Score</h5>
                            <small className="text-muted">
                                Enter customer PAN & KYC details to generate complete credit report
                            </small>
                        </div>
                        <div className="card-body">
                            <form onSubmit={handleFormSubmit} noValidate>
                                <div className="mb-3">
                                    <label className="form-label fw-semibold">
                                        Debit Wallet / Account <span className="text-danger">*</span>
                                    </label>
                                    <select
                                        className={`form-select ${errors.account_id ? 'is-invalid' : ''}`}
                                        value={selectedAccountId}
                                        onChange={(e) => setSelectedAccountId(e.target.value)}
                                    >
                                        <option value="">Select Account</option>
                                        {accounts.map((acc) => (
                                            <option key={acc.id} value={acc.id}>
                                                {acc.account_number || acc.name || `Account #${acc.id}`} — Bal: ₹
                                                {acc.balance ?? acc.wallet_balance ?? '0.00'}
                                            </option>
                                        ))}
                                    </select>
                                    {errors.account_id && (
                                        <div className="invalid-feedback">{errors.account_id}</div>
                                    )}
                                </div>

                                <div className="row g-3">
                                    <div className="col-md-6">
                                        <label className="form-label fw-semibold">
                                            Full Name (as per PAN) <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            name="name"
                                            className={`form-control ${errors.name ? 'is-invalid' : ''}`}
                                            placeholder="Enter full name"
                                            value={formData.name}
                                            onChange={handleChange}
                                        />
                                        {errors.name && <div className="invalid-feedback">{errors.name}</div>}
                                    </div>

                                    <div className="col-md-6">
                                        <label className="form-label fw-semibold">
                                            Mobile Number <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            type="tel"
                                            name="mobile"
                                            className={`form-control ${errors.mobile ? 'is-invalid' : ''}`}
                                            placeholder="10-digit mobile number"
                                            value={formData.mobile}
                                            onChange={handleChange}
                                        />
                                        {errors.mobile && <div className="invalid-feedback">{errors.mobile}</div>}
                                    </div>

                                    <div className="col-md-6">
                                        <label className="form-label fw-semibold">
                                            PAN Number <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            name="pan"
                                            className={`form-control text-uppercase ${errors.pan ? 'is-invalid' : ''}`}
                                            placeholder="ABCDE1234F"
                                            value={formData.pan}
                                            onChange={handleChange}
                                        />
                                        {errors.pan && <div className="invalid-feedback">{errors.pan}</div>}
                                    </div>

                                    <div className="col-md-6">
                                        <label className="form-label fw-semibold">
                                            Date of Birth <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            type="date"
                                            name="dob"
                                            className={`form-control ${errors.dob ? 'is-invalid' : ''}`}
                                            value={formData.dob}
                                            onChange={handleChange}
                                        />
                                        {errors.dob && <div className="invalid-feedback">{errors.dob}</div>}
                                    </div>

                                    <div className="col-md-6">
                                        <label className="form-label fw-semibold">
                                            Gender <span className="text-danger">*</span>
                                        </label>
                                        <select
                                            name="gender"
                                            className={`form-select ${errors.gender ? 'is-invalid' : ''}`}
                                            value={formData.gender}
                                            onChange={handleChange}
                                        >
                                            <option value="male">Male</option>
                                            <option value="female">Female</option>
                                            <option value="other">Other</option>
                                        </select>
                                        {errors.gender && <div className="invalid-feedback">{errors.gender}</div>}
                                    </div>

                                    <div className="col-md-6">
                                        <label className="form-label fw-semibold">
                                            Pincode <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            type="text"
                                            name="pincode"
                                            className={`form-control ${errors.pincode ? 'is-invalid' : ''}`}
                                            placeholder="6-digit pincode"
                                            value={formData.pincode}
                                            onChange={handleChange}
                                        />
                                        {errors.pincode && <div className="invalid-feedback">{errors.pincode}</div>}
                                    </div>

                                    <div className="col-12">
                                        <label className="form-label fw-semibold">
                                            Full Address <span className="text-danger">*</span>
                                        </label>
                                        <textarea
                                            name="address"
                                            rows="2"
                                            className={`form-control ${errors.address ? 'is-invalid' : ''}`}
                                            placeholder="Enter complete residential address"
                                            value={formData.address}
                                            onChange={handleChange}
                                        ></textarea>
                                        {errors.address && <div className="invalid-feedback">{errors.address}</div>}
                                    </div>
                                </div>

                                <div className="d-grid mt-4">
                                    <button type="submit" className="btn btn-primary btn-lg fw-semibold">
                                        <i className="bx bx-search-alt me-1"></i>
                                        Check CIBIL Score (₹{CIBIL_FEE})
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>

                {/* CIBIL Checked List */}
                <div className="col-lg-7">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-header bg-white py-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                            <div>
                                <h5 className="mb-0 fw-bold">
                                    CIBIL Check List ({historyList.length})
                                </h5>
                                <small className="text-muted">
                                    Click Download to save PDF or View to open complete report
                                </small>
                            </div>
                            <div className="d-flex gap-2">
                                <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    placeholder="Search name, PAN, mobile..."
                                    style={{ minWidth: '200px' }}
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-primary"
                                    onClick={fetchCibilHistory}
                                    disabled={historyLoading}
                                    title="Refresh List"
                                >
                                    <i className="bx bx-refresh"></i>
                                </button>
                            </div>
                        </div>
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0">
                                <thead className="table-light">
                                    <tr>
                                        <th>#</th>
                                        <th>Applicant</th>
                                        <th>PAN / Mobile</th>
                                        <th>Score</th>
                                        <th>Status</th>
                                        <th className="text-end">Action</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {historyLoading ? (
                                        <tr>
                                            <td colSpan="6" className="text-center py-4">
                                                <span className="spinner-border spinner-border-sm me-2"></span>
                                                Loading CIBIL list...
                                            </td>
                                        </tr>
                                    ) : filteredHistory.length === 0 ? (
                                        <tr>
                                            <td colSpan="6" className="text-center py-4 text-muted">
                                                No CIBIL check records found.
                                            </td>
                                        </tr>
                                    ) : (
                                        filteredHistory.map((item, idx) => {
                                            const parsed = extractCibilReport(item.response);
                                            const scoreMeta = getScoreMeta(parsed?.score);
                                            const isSuccess = Number(item.status) === 1 && !item.message;
                                            const rowKey = item.id || item.txnid;
                                            const isDownloading = downloadingId === rowKey;
                                            return (
                                                <tr key={rowKey || idx}>
                                                    <td>{idx + 1}</td>
                                                    <td>
                                                        <div className="fw-semibold text-dark">
                                                            {item.full_name}
                                                        </div>
                                                        <div className="small text-muted">
                                                            {item.txnid}
                                                        </div>
                                                        <div className="small text-muted">
                                                            {item.created_at
                                                                ? new Date(item.created_at).toLocaleString('en-IN')
                                                                : '-'}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <div className="fw-medium">{item.pan}</div>
                                                        <div className="small text-muted">{item.mobile}</div>
                                                    </td>
                                                    <td>
                                                        {parsed?.score !== null && parsed?.score !== undefined ? (
                                                            <span
                                                                className="badge text-white fs-6"
                                                                style={{ backgroundColor: scoreMeta.hex }}
                                                            >
                                                                {parsed.score}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted">-</span>
                                                        )}
                                                    </td>
                                                    <td>
                                                        {isSuccess ? (
                                                            <span className="badge bg-success">Success</span>
                                                        ) : (
                                                            <span className="badge bg-danger">
                                                                {item.message || 'Failed'}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="text-end">
                                                        {item.response ? (
                                                            <div className="d-inline-flex gap-1">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-sm btn-success"
                                                                    onClick={() => handleDirectDownload(item)}
                                                                    disabled={isDownloading}
                                                                    title="Download CIBIL Report PDF"
                                                                >
                                                                    {isDownloading ? (
                                                                        <span className="spinner-border spinner-border-sm"></span>
                                                                    ) : (
                                                                        <>
                                                                            <i className="bx bx-download me-1"></i>
                                                                            Download
                                                                        </>
                                                                    )}
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-sm btn-outline-primary"
                                                                    onClick={() => handleViewReport(item)}
                                                                    title="View Complete Report"
                                                                >
                                                                    <i className="bx bx-show"></i>
                                                                </button>
                                                            </div>
                                                        ) : (
                                                            <span className="text-muted small">No Data</span>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>

            {/* Offscreen container for instant PDF download from list */}
            {pdfRenderItem && (
                <div
                    style={{
                        position: 'fixed',
                        left: '-99999px',
                        top: 0,
                        width: '1050px',
                        backgroundColor: '#ffffff',
                        zIndex: -1,
                    }}
                >
                    <div ref={hiddenPdfRef}>
                        <CibilReportView
                            reportPayload={pdfRenderItem.response}
                            applicantInfo={pdfRenderItem}
                            showActions={false}
                        />
                    </div>
                </div>
            )}

            {/* MPIN Confirmation Modal */}
            <MpinModal
                isOpen={showMpinModal}
                onClose={() => !submitting && setShowMpinModal(false)}
                onConfirm={handleMpinConfirm}
                title="Authorize CIBIL Check"
                serviceTitle="CIBIL Credit Score Check"
                amount={CIBIL_FEE}
                memberInfo={{
                    name: formData.name,
                    id: formData.pan,
                    mobile: formData.mobile,
                }}
                accountInfo={
                    selectedAccount
                        ? `${selectedAccount.account_number || selectedAccount.name || 'Account #' + selectedAccount.id}`
                        : `Account #${selectedAccountId}`
                }
                walletName="Utility Wallet"
                loading={submitting}
            />
        </div>
    );
};

export default CibilCheck;
