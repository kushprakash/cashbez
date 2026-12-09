import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import Pageheader from '../layouts/Pageheader';
import ApiService from '../core/services/ApiService';
import CibilReportView from './CibilReportView';

const CibilReportPage = () => {
    const { txnid } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const apiService = ApiService();

    const [reportPayload, setReportPayload] = useState(location.state?.report || null);
    const [applicantInfo, setApplicantInfo] = useState(location.state?.applicant || null);
    const [loading, setLoading] = useState(!location.state?.report && Boolean(txnid));
    const [error, setError] = useState(null);

    useEffect(() => {
        if (location.state?.report) {
            setReportPayload(location.state.report);
            setApplicantInfo(location.state.applicant || null);
            setLoading(false);
            return;
        }

        if (!txnid) {
            setLoading(false);
            return;
        }

        const fetchReportByTxn = async () => {
            try {
                setLoading(true);
                setError(null);
                const response = await apiService.vGet('/api/v2/cibil-check-list');
                if (response?.data?.status === 1) {
                    const list = response.data.data || [];
                    const found = list.find((item) => String(item.txnid) === String(txnid));
                    if (found && found.response) {
                        setReportPayload(found.response);
                        setApplicantInfo(found);
                    } else {
                        setError('CIBIL report not found for this transaction ID.');
                    }
                } else {
                    setError(response?.data?.message || 'Failed to fetch CIBIL report.');
                }
            } catch (err) {
                console.error('Error loading CIBIL report:', err);
                setError('Failed to load CIBIL report.');
            } finally {
                setLoading(false);
            }
        };

        fetchReportByTxn();
    }, [txnid, location.state]);

    return (
        <div className="container-fluid">
            <Pageheader
                mainheading="CIBIL Credit Report"
                parentfolder="Banking"
                activepage="CIBIL Report"
                buttons={
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-primary"
                        onClick={() => navigate('/banking/cibil-check')}
                    >
                        <i className="bx bx-arrow-back me-1"></i> Back to CIBIL Check & List
                    </button>
                }
            />

            {loading ? (
                <div className="card border-0 shadow-sm">
                    <div className="card-body text-center py-5">
                        <div className="spinner-border text-primary mb-2" role="status"></div>
                        <div className="text-muted">Loading complete CIBIL report...</div>
                    </div>
                </div>
            ) : error || !reportPayload ? (
                <div className="card border-0 shadow-sm">
                    <div className="card-body text-center py-5">
                        <p className="text-danger fw-semibold mb-3">
                            {error || 'No CIBIL report data available.'}
                        </p>
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => navigate('/banking/cibil-check')}
                        >
                            Go to CIBIL Check
                        </button>
                    </div>
                </div>
            ) : (
                <CibilReportView
                    reportPayload={reportPayload}
                    applicantInfo={applicantInfo}
                    showActions={true}
                />
            )}
        </div>
    );
};

export default CibilReportPage;
