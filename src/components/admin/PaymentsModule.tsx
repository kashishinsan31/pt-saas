import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  formatAED,
  formatReadableDate,
  formatDubaiTime,
  calculatePackageCheckoutBreakdown,
} from '../../utils/dubaiTime';
import { exportToCSV, exportToPDFPrint } from '../../utils/exportUtils';
import { PaymentRecord } from '../../types';
import {
  CreditCard,
  DollarSign,
  Download,
  FileText,
  Filter,
  Plus,
  Search,
  CheckCircle,
  AlertCircle,
  Printer,
  X,
  RefreshCw,
  Link2,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';

export const PaymentsModule: React.FC = () => {
  const {
    payments,
    clients,
    leads,
    packageDefinitions,
    clientPackages,
    settings,
    purchasePackage,
    upgradeOrDowngradePackage,
    settlePendingPaymentByAdmin,
    linkClientAsConvertedLead,
    validatePromoCode,
    syncWithStripe,
    assignPaymentToClient,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isSyncingStripe, setIsSyncingStripe] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [assignSelections, setAssignSelections] = useState<Record<string, string>>({});
  const [assigningId, setAssigningId] = useState<string | null>(null);

  const handleSyncWithStripe = async () => {
    setIsSyncingStripe(true);
    setSyncFeedback(null);
    try {
      const res = await syncWithStripe();
      setSyncFeedback({
        success: res.success,
        message: res.message || (res.success ? 'Synced payments from Stripe gateway.' : 'Error communicating with Stripe gateway.'),
      });
    } catch (err: any) {
      setSyncFeedback({
        success: false,
        message: err?.message || 'Error communicating with Stripe synchronization gateway.',
      });
    } finally {
      setIsSyncingStripe(false);
    }
  };

  const handleAssignClient = async (paymentId: string) => {
    const targetClientId = assignSelections[paymentId] || clients[0]?.id;
    if (!targetClientId) return;
    setAssigningId(paymentId);
    try {
      const res = await assignPaymentToClient(paymentId, targetClientId);
      setSyncFeedback({ success: res.success, message: res.message });
    } finally {
      setAssigningId(null);
    }
  };

  // Record Offline Payment Modal
  const [isRecordModalOpen, setIsRecordModalOpen] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState(clients[0]?.id || '');
  const [selectedPackageDefId, setSelectedPackageDefId] = useState(packageDefinitions[0]?.id || '');
  const [paymentMethod, setPaymentMethod] = useState<'Cash' | 'Bank Transfer' | 'Card'>('Cash');
  const [offlineCheckoutChargesAED, setOfflineCheckoutChargesAED] = useState<string>(String(settings.defaultCheckoutChargeAED ?? 0));
  const [offlineCheckoutChargesLabel, setOfflineCheckoutChargesLabel] = useState<string>(settings.defaultCheckoutChargeLabel || 'Checkout Fee');
  const [offlineVatRatePercent, setOfflineVatRatePercent] = useState<string>(String(settings.vatRatePercent ?? 5));
  const [offlinePromoCode, setOfflinePromoCode] = useState<string>('');
  const [offlineNotes, setOfflineNotes] = useState<string>('');
  const [offlineError, setOfflineError] = useState<string>('');

  // Pending Payment Settlement Modal
  const [settleTargetPay, setSettleTargetPay] = useState<PaymentRecord | null>(null);
  const [settleMethod, setSettleMethod] = useState<'Cash' | 'Bank Transfer' | 'Card'>('Cash');
  const [settleChargesAED, setSettleChargesAED] = useState<string>('0');
  const [settleChargesLabel, setSettleChargesLabel] = useState<string>('Checkout Fee');
  const [settleVatPercent, setSettleVatPercent] = useState<string>('5');
  const [settleRef, setSettleRef] = useState<string>('');
  const [settleNotes, setSettleNotes] = useState<string>('');

  const openRecordModal = () => {
    setSelectedClientId(clients[0]?.id || '');
    setSelectedPackageDefId(packageDefinitions[0]?.id || '');
    setPaymentMethod('Cash');
    setOfflineCheckoutChargesAED(String(settings.defaultCheckoutChargeAED ?? 0));
    setOfflineCheckoutChargesLabel(settings.defaultCheckoutChargeLabel || 'Checkout Fee');
    setOfflineVatRatePercent(String(settings.vatRatePercent ?? 5));
    setOfflinePromoCode('');
    setOfflineNotes('');
    setOfflineError('');
    setIsRecordModalOpen(true);
  };

  const openSettleModal = (pay: PaymentRecord) => {
    setSettleTargetPay(pay);
    setSettleMethod('Cash');
    setSettleChargesAED(String(pay.checkoutChargesAED ?? settings.defaultCheckoutChargeAED ?? 0));
    setSettleChargesLabel(pay.checkoutChargesLabel || settings.defaultCheckoutChargeLabel || 'Checkout Fee');
    setSettleVatPercent(String(pay.vatRatePercent ?? settings.vatRatePercent ?? 5));
    setSettleRef('');
    setSettleNotes('');
  };

  const handleConfirmSettle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleTargetPay) return;
    const chargesNum = Math.max(0, Number(settleChargesAED) || 0);
    const vatNum = Math.max(0, Number(settleVatPercent) || 0);
    const res = settlePendingPaymentByAdmin(settleTargetPay.id, settleMethod, {
      checkoutChargesAED: chargesNum,
      ...(chargesNum > 0 ? { checkoutChargesLabel: settleChargesLabel.trim() || 'Checkout Fee' } : {}),
      vatRatePercent: vatNum,
      ...(settleRef.trim() ? { transactionReference: settleRef.trim() } : {}),
      ...(settleNotes.trim() ? { notes: settleNotes.trim() } : {}),
    });
    setSyncFeedback({ success: res.success, message: res.message });
    if (res.success) {
      setSettleTargetPay(null);
    }
  };

  const handleRecordOfflinePayment = (e: React.FormEvent) => {
    e.preventDefault();
    setOfflineError('');
    const client = clients.find((c) => c.id === selectedClientId);
    const pkgDef = packageDefinitions.find((d) => d.id === selectedPackageDefId);
    if (!client || !pkgDef) {
      setOfflineError('Please select a valid client and package.');
      return;
    }

    const chargesNum = Math.max(0, Number(offlineCheckoutChargesAED) || 0);
    const vatNum = Math.max(0, Number(offlineVatRatePercent) || 0);
    const promoClean = offlinePromoCode.trim().toUpperCase();
    const promoCheck = promoClean ? validatePromoCode(promoClean, pkgDef.priceAED, pkgDef.id) : null;
    if (promoClean && promoCheck && !promoCheck.isValid) {
      setOfflineError(promoCheck.errorMessage || 'Invalid promo code.');
      return;
    }

    const discountAmt = promoCheck?.isValid ? promoCheck.discountAmountAED : 0;
    const breakdown = calculatePackageCheckoutBreakdown({
      basePriceAED: pkgDef.priceAED,
      discountAmountAED: discountAmt,
      checkoutChargesAED: chargesNum,
      vatRatePercent: vatNum,
    });

    const hasPriorPkg = clientPackages.some((p) => p.clientId === client.id);

    const res = hasPriorPkg
      ? upgradeOrDowngradePackage(client.id, pkgDef.id, {
          activationMode: 'PAID',
          paymentMethod,
          carryOverCredits: true,
          ...(promoClean ? { promoCode: promoClean, discountAmountAED: breakdown.discountAmountAED } : {}),
          checkoutChargesAED: breakdown.checkoutChargesAED,
          ...(chargesNum > 0 ? { checkoutChargesLabel: offlineCheckoutChargesLabel.trim() || 'Checkout Fee' } : {}),
          vatRatePercent: breakdown.vatRatePercent,
          ...(offlineNotes.trim() ? { notes: offlineNotes.trim() } : {}),
        })
      : purchasePackage(
          client.id,
          pkgDef.id,
          paymentMethod,
          false,
          undefined,
          false,
          undefined,
          {
            ...(promoClean ? { discountCode: promoClean } : {}),
            discountAmountAED: breakdown.discountAmountAED,
            checkoutChargesAED: breakdown.checkoutChargesAED,
            ...(chargesNum > 0 ? { checkoutChargesLabel: offlineCheckoutChargesLabel.trim() || 'Checkout Fee' } : {}),
            vatRatePercent: breakdown.vatRatePercent,
            vatAmountAED: breakdown.vatAmountAED,
            totalAmountAED: breakdown.totalAmountAED,
            allotmentType: 'ALLOTMENT',
            ...(client.sourceLeadId ? { sourceLeadId: client.sourceLeadId } : {}),
            ...(offlineNotes.trim() ? { notes: offlineNotes.trim() } : {}),
          }
        );

    if (res.success) {
      setSyncFeedback({ success: true, message: res.message });
      setIsRecordModalOpen(false);
    } else {
      setOfflineError(res.message);
    }
  };

  const handleExportCSV = () => {
    const headers = [
      'Payment ID',
      'Client Name',
      'Package Name',
      'Allotment Type',
      'Base (AED)',
      'Discount (AED)',
      'Checkout Charges (AED)',
      'VAT %',
      'VAT (AED)',
      'Total (AED)',
      'Paid (AED)',
      'Date',
      'Time (GST)',
      'Method',
      'Status',
      'Ref',
    ];
    const rows = payments.map((p) => {
      const client = clients.find((c) => c.id === p.clientId);
      const timeStr = formatDubaiTime((p as any).paidAt || (p as any).failedAt || p.createdAt);
      return [
        p.id,
        client?.fullName || 'Client',
        p.packageName,
        p.allotmentType || 'ALLOTMENT',
        p.baseAmountAED ?? p.amountAED,
        p.discountAmountAED ?? 0,
        p.checkoutChargesAED ?? 0,
        p.vatRatePercent ?? 5,
        p.vatAmountAED ?? 0,
        p.amountAED,
        p.amountPaidAED,
        p.paymentDate,
        timeStr || 'N/A',
        p.paymentMethod,
        p.status,
        p.transactionReference,
      ];
    });
    exportToCSV('Waiter_Walk_Payment_Report', headers, rows);
  };

  const printReceipt = (payId: string) => {
    const pay = payments.find((p) => p.id === payId);
    if (!pay) return;
    const client = clients.find((c) => c.id === pay.clientId);
    const matchedDef = packageDefinitions.find(
      (d) => d.name.toLowerCase() === (pay.packageName || '').replace(/\s*\(Auto-Pay Renewal\)$/i, '').trim().toLowerCase()
    );
    const validityDays = matchedDef?.validityDays || 30;
    const badgeBg = pay.status === 'Paid' ? '#dcfce7' : pay.status === 'Failed' ? '#fee2e2' : '#fef3c7';
    const badgeFg = pay.status === 'Paid' ? '#166534' : pay.status === 'Failed' ? '#991b1b' : '#92400e';
    const baseAmt = pay.baseAmountAED ?? pay.amountAED;
    const discAmt = pay.discountAmountAED ?? 0;
    const chargesAmt = pay.checkoutChargesAED ?? 0;
    const vatPct = pay.vatRatePercent ?? 5;
    const vatAmt = pay.vatAmountAED ?? 0;

    const receiptHtml = `
      <div style="border: 2px solid #1e3a8a; padding: 24px; border-radius: 12px; max-width: 600px; margin: 0 auto;">
        <div style="display: flex; justify-content: space-between; border-bottom: 2px solid #e2e8f0; padding-bottom: 12px;">
          <div>
            <h2 style="margin: 0; color: #1e3a8a;">OFFICIAL PAYMENT RECEIPT</h2>
            <p style="margin: 4px 0 0 0; font-size: 12px; color: #64748b;">Receipt ID: ${pay.id} • Ref: ${pay.transactionReference}${pay.allotmentType ? ` • ${pay.allotmentType}` : ''}</p>
          </div>
          <div style="text-align: right;">
            <span style="background: ${badgeBg}; color: ${badgeFg}; padding: 4px 12px; border-radius: 9999px; font-weight: bold; font-size: 12px;">STATUS: ${pay.status.toUpperCase()}</span>
          </div>
        </div>

        <div style="margin-top: 20px; font-size: 13px; display: grid; grid-template-columns: 1fr 1fr; gap: 16px;">
          <div>
            <strong>BILLED TO:</strong><br/>
            ${client?.fullName || 'Client'}<br/>
            ${client?.communityName || 'Dubai'}, UAE<br/>
            ${client?.whatsappNumber || ''}
          </div>
          <div>
            <strong>PAYMENT DETAILS:</strong><br/>
            Date: ${formatReadableDate(pay.paymentDate) || pay.paymentDate}<br/>
            ${(() => { const t = formatDubaiTime((pay as any).paidAt || (pay as any).failedAt || pay.createdAt); return t ? `Time: ${t}<br/>` : ''; })()}
            Method: ${pay.paymentMethod}<br/>
            Timezone: Asia/Dubai (GST)
          </div>
        </div>

        <table style="width: 100%; margin-top: 24px; border-collapse: collapse; font-size: 13px;">
          <thead>
            <tr style="background: #0f172a; color: white; text-align: left;">
              <th style="padding: 8px;">Description</th>
              <th style="padding: 8px; text-align: right;">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0;">${pay.packageName} (${validityDays}-Day Validity Base Price)</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0; text-align: right; font-weight: bold;">AED ${baseAmt.toLocaleString()}</td>
            </tr>
            ${discAmt > 0 ? `
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0; color: #166534;">Discount ${pay.discountCode ? `(${pay.discountCode})` : ''}</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0; text-align: right; color: #166534;">-AED ${discAmt.toLocaleString()}</td>
            </tr>` : ''}
            ${chargesAmt > 0 ? `
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0; color: #3730a3;">${pay.checkoutChargesLabel || 'Checkout Charges'} (Separate from package)</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0; text-align: right; color: #3730a3;">+AED ${chargesAmt.toLocaleString()}</td>
            </tr>` : ''}
            <tr>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0;">UAE VAT (${vatPct}%)</td>
              <td style="padding: 10px 8px; border-bottom: 1px solid #e2e8f0; text-align: right;">+AED ${vatAmt.toLocaleString()}</td>
            </tr>
          </tbody>
        </table>

        <div style="text-align: right; margin-top: 20px; font-size: 16px; font-weight: bold; color: #0f172a;">
          TOTAL INVOICE: AED ${pay.amountAED.toLocaleString()} &nbsp;|&nbsp; TOTAL PAID: AED ${pay.amountPaidAED.toLocaleString()}
        </div>
      </div>
    `;

    exportToPDFPrint(`Receipt_${pay.id}`, receiptHtml);
  };

  const filteredPayments = payments
    .filter((p) => {
      const client = clients.find((c) => c.id === p.clientId);
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !q ||
        p.id.toLowerCase().includes(q) ||
        (p.packageName || '').toLowerCase().includes(q) ||
        (p.transactionReference || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q) ||
        (client?.fullName || '').toLowerCase().includes(q) ||
        (client?.email || '').toLowerCase().includes(q) ||
        (p.clientId || '').toLowerCase().includes(q);

      const matchesMethod = methodFilter === 'ALL' || p.paymentMethod === methodFilter;
      const matchesStatus = statusFilter === 'ALL' || p.status === statusFilter;

      return matchesSearch && matchesMethod && matchesStatus;
    })
    .sort((a, b) => {
      const timeA = new Date(a.createdAt || a.paymentDate || 0).getTime() || 0;
      const timeB = new Date(b.createdAt || b.paymentDate || 0).getTime() || 0;
      return timeB - timeA;
    });

  const totalCollected = payments.filter((p) => p.status === 'Paid').reduce((sum, p) => sum + p.amountPaidAED, 0);

  return (
    <div className="space-y-6">
      {/* Module Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">Payment Records & Financial Collections</h2>
          <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs">
            <span className="text-slate-500">
              Verified: <strong className="text-emerald-700">{formatAED(totalCollected)}</strong>
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-amber-700 font-semibold">
              Pending: {payments.filter((p) => p.status === 'Pending').length} ({formatAED(payments.filter((p) => p.status === 'Pending').reduce((acc, p) => acc + (p.amountAED || 0), 0))})
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-red-700 font-semibold">
              Declined / Failed: {payments.filter((p) => p.status === 'Failed').length}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSyncWithStripe}
            disabled={isSyncingStripe}
            className="bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 font-bold text-xs px-3.5 py-2.5 rounded-xl flex items-center space-x-1.5 transition-colors disabled:opacity-50 cursor-pointer shadow-xs"
            title="Polls Stripe API for recent successful and declined charges"
          >
            <RefreshCw className={`w-4 h-4 text-purple-700 ${isSyncingStripe ? 'animate-spin' : ''}`} />
            <span>{isSyncingStripe ? 'Syncing...' : 'Sync with Stripe'}</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs px-3.5 py-2.5 rounded-xl border border-slate-300 flex items-center space-x-1.5 transition-colors shadow-xs"
          >
            <Download className="w-4 h-4 text-slate-600" />
            <span>Export CSV</span>
          </button>

          <button
            onClick={openRecordModal}
            className="bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs px-4 py-2.5 rounded-xl shadow-md flex items-center space-x-2 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Record Cash / Bank Payment</span>
          </button>
        </div>
      </div>

      {syncFeedback && (
        <div className={`p-3 rounded-xl text-xs font-semibold flex items-center justify-between animate-in fade-in ${syncFeedback.success ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>
          <span>{syncFeedback.message}</span>
          <button onClick={() => setSyncFeedback(null)} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input
            type="text"
            placeholder="Search payments by ID, client, package..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
          />
        </div>

        <div>
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
          >
            <option value="ALL">All Payment Methods</option>
            <option value="Stripe">Stripe (Recurring/Online)</option>
            <option value="Card">Card</option>
            <option value="Cash">Cash</option>
            <option value="Bank Transfer">Bank Transfer</option>
          </select>
        </div>

        <div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white"
          >
            <option value="ALL">All Payment Statuses</option>
            <option value="Paid">Paid</option>
            <option value="Pending">Pending</option>
            <option value="Failed">Failed</option>
            <option value="Superseded">Superseded</option>
          </select>
        </div>
      </div>

      {/* Payments Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider">
                <th className="py-3 px-4">Payment Ref</th>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Package</th>
                <th className="py-3 px-4">Amount Paid</th>
                <th className="py-3 px-4">Method, Date & Time</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs text-slate-800">
              {filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400">
                    No payment records matching filter.
                  </td>
                </tr>
              ) : (
                filteredPayments.map((pay) => {
                  const client = clients.find((c) => c.id === pay.clientId);
                  const isUnmatched = !client || pay.clientId === 'PENDING_MATCH' || pay.clientId === 'UNMATCHED' || pay.clientId === 'UNKNOWN';

                  return (
                    <tr key={pay.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                        <div>{pay.id}</div>
                        {pay.transactionReference && (
                          <div className="text-[10px] font-normal text-slate-400 truncate max-w-[160px]" title={pay.transactionReference}>
                            {pay.transactionReference}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        {isUnmatched ? (
                          <div className="space-y-1.5">
                            <span className="inline-block px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-bold">
                              Unmatched ({pay.clientId || 'UNKNOWN'})
                            </span>
                            {pay.notes && (
                              <div className="text-[10px] text-slate-600 max-w-xs leading-snug">{pay.notes}</div>
                            )}
                            {clients.length > 0 && (
                              <div className="flex items-center gap-1 pt-0.5">
                                <select
                                  value={assignSelections[pay.id] || clients[0]?.id || ''}
                                  onChange={(e) => setAssignSelections((prev) => ({ ...prev, [pay.id]: e.target.value }))}
                                  className="text-[10px] border border-slate-300 rounded px-1.5 py-1 bg-white max-w-[140px]"
                                >
                                  {clients.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.fullName} ({c.id})
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => handleAssignClient(pay.id)}
                                  disabled={assigningId === pay.id}
                                  className="px-2 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded text-[10px] font-bold disabled:opacity-50"
                                >
                                  {assigningId === pay.id ? '...' : 'Assign'}
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <>
                            <div className="font-bold text-slate-900">{client.fullName}</div>
                            <div className="text-[10px] text-slate-500">{client.communityName} • {client.id}</div>
                          </>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-slate-800">{pay.packageName}</span>
                          {pay.allotmentType && (
                            <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                              pay.allotmentType === 'UPGRADE'
                                ? 'bg-emerald-100 text-emerald-800'
                                : pay.allotmentType === 'DOWNGRADE'
                                ? 'bg-amber-100 text-amber-800'
                                : pay.allotmentType === 'RENEWAL'
                                ? 'bg-purple-100 text-purple-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}>
                              {pay.allotmentType}
                            </span>
                          )}
                        </div>
                        {pay.packageId && (
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5">Pkg: {pay.packageId}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-black text-slate-900">
                          {formatAED(pay.status === 'Paid' ? pay.amountPaidAED : pay.amountAED)}
                        </div>
                        <div className="text-[10px] text-slate-500 space-y-0.5 mt-0.5">
                          {pay.baseAmountAED !== undefined && <div>Base: {formatAED(pay.baseAmountAED)}</div>}
                          {(pay.discountAmountAED || 0) > 0 && (
                            <div className="text-emerald-700">Disc: -{formatAED(pay.discountAmountAED || 0)}</div>
                          )}
                          {(pay.checkoutChargesAED || 0) > 0 && (
                            <div className="text-indigo-700">
                              {pay.checkoutChargesLabel || 'Charges'}: +{formatAED(pay.checkoutChargesAED || 0)}
                            </div>
                          )}
                          {pay.vatAmountAED !== undefined && (
                            <div className="text-blue-700">
                              VAT ({pay.vatRatePercent ?? 5}%): +{formatAED(pay.vatAmountAED)}
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-bold text-blue-900">{pay.paymentMethod}</div>
                        <div className="text-[11px] font-medium text-slate-700">
                          {formatReadableDate(pay.paymentDate) || pay.paymentDate}
                        </div>
                        {(() => {
                          const timeStr = formatDubaiTime((pay as any).paidAt || (pay as any).failedAt || pay.createdAt);
                          return timeStr ? (
                            <div className="text-[10px] font-semibold text-slate-500">{timeStr}</div>
                          ) : null;
                        })()}
                      </td>

                      <td className="py-3.5 px-4">
                        <span
                          className={`inline-flex items-center space-x-1 px-2.5 py-1 rounded-full text-[10px] font-black ${
                            pay.status === 'Paid'
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              : pay.status === 'Failed'
                              ? 'bg-red-100 text-red-800 border border-red-300'
                              : pay.status === 'Superseded'
                              ? 'bg-slate-100 text-slate-600 border border-slate-300'
                              : 'bg-amber-100 text-amber-800 border border-amber-300'
                          }`}
                        >
                          {pay.status === 'Paid' ? (
                            <>
                              <CheckCircle className="w-3 h-3 text-emerald-600" />
                              <span>SUCCESS / PAID</span>
                            </>
                          ) : pay.status === 'Failed' ? (
                            <>
                              <AlertCircle className="w-3 h-3 text-red-600" />
                              <span>FAILED / DECLINED</span>
                            </>
                          ) : (
                            <span>{pay.status.toUpperCase()}</span>
                          )}
                        </span>
                        {pay.status === 'Failed' && pay.notes && (
                          <div className="text-[10px] text-red-700 font-medium mt-1 max-w-xs leading-tight bg-red-50 p-1.5 rounded-lg border border-red-200">
                            {pay.notes}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {pay.status === 'Pending' && !isUnmatched && (
                            <button
                              type="button"
                              onClick={() => openSettleModal(pay)}
                              className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded text-[10px] cursor-pointer"
                            >
                              Collect & Activate
                            </button>
                          )}
                          <button
                            onClick={() => printReceipt(pay.id)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold rounded text-[10px] inline-flex items-center space-x-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3 text-slate-600" />
                            <span>Receipt</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Cash / Bank / Card Payment Modal */}
      {isRecordModalOpen && (() => {
        const targetClient = clients.find((c) => c.id === selectedClientId);
        const targetDef = packageDefinitions.find((p) => p.id === selectedPackageDefId);
        const clientHasPriorPkg = targetClient ? clientPackages.some((p) => p.clientId === targetClient.id) : false;
        const leadVerified = targetClient
          ? Boolean(
              targetClient.sourceLeadId ||
                leads.some(
                  (l) =>
                    l.stage === 'Converted' &&
                    (l.convertedClientId === targetClient.id ||
                      (targetClient.email && l.email && l.email.toLowerCase() === targetClient.email.toLowerCase()))
                )
            )
          : false;

        const currentPkg = targetClient
          ? clientPackages.find((p) => p.clientId === targetClient.id && p.status === 'Active') ||
            clientPackages.find((p) => p.clientId === targetClient.id)
          : null;
        const prevDef = packageDefinitions.find((d) => d.id === currentPkg?.packageDefinitionId);
        const prevBase = currentPkg?.basePriceAED ?? prevDef?.priceAED ?? 0;

        const autoChangeType =
          clientHasPriorPkg && targetDef
            ? targetDef.priceAED > prevBase || (targetDef.priceAED === prevBase && targetDef.sessionCount >= (prevDef?.sessionCount ?? 0))
              ? 'UPGRADE'
              : 'DOWNGRADE'
            : null;

        const chargesNum = Math.max(0, Number(offlineCheckoutChargesAED) || 0);
        const vatNum = Math.max(0, Number(offlineVatRatePercent) || 0);
        const promoClean = offlinePromoCode.trim().toUpperCase();
        const promoCheck = promoClean && targetDef ? validatePromoCode(promoClean, targetDef.priceAED, targetDef.id) : null;
        const discountAmt = promoCheck?.isValid ? promoCheck.discountAmountAED : 0;
        const breakdown = targetDef
          ? calculatePackageCheckoutBreakdown({
              basePriceAED: targetDef.priceAED,
              discountAmountAED: discountAmt,
              checkoutChargesAED: chargesNum,
              vatRatePercent: vatNum,
            })
          : null;

        return (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full p-6 border border-slate-200 max-h-[92vh] overflow-y-auto">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100 mb-4">
                <div>
                  <h3 className="font-bold text-slate-900 text-base">
                    {clientHasPriorPkg ? `Record ${autoChangeType || 'Upgrade/Downgrade'} Payment` : 'Record Initial Allotment Payment'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {clientHasPriorPkg
                      ? 'Client has existing package history — routed as Upgrade/Downgrade with full ledger sync.'
                      : 'Initial package allotment requires a Converted Lead and itemizes VAT + checkout charges.'}
                  </p>
                </div>
                <button onClick={() => setIsRecordModalOpen(false)} className="text-slate-400 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleRecordOfflinePayment} className="space-y-4 text-xs">
                {offlineError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 font-semibold">
                    {offlineError}
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Select Client</label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => {
                      setSelectedClientId(e.target.value);
                      setOfflineError('');
                    }}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName} ({c.communityName}) {clientPackages.some((p) => p.clientId === c.id) ? '— Upgrade/Downgrade Only' : '— Initial Allotment'}
                      </option>
                    ))}
                  </select>
                </div>

                {targetClient && !clientHasPriorPkg && !leadVerified && (
                  <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-2">
                    <div className="font-bold text-amber-950 flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>Converted Lead Link Required First</span>
                    </div>
                    <p className="text-[11px] text-amber-800">
                      Initial package allotment is allowed only after a lead is converted into a client.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const linkRes = linkClientAsConvertedLead(targetClient.id);
                        setSyncFeedback({ success: linkRes.success, message: linkRes.message });
                        setOfflineError('');
                      }}
                      className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg font-bold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      <span>Link as Converted Lead</span>
                    </button>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700 uppercase">
                      {clientHasPriorPkg ? 'Target Upgrade / Downgrade Package' : 'Initial Package'}
                    </label>
                    {autoChangeType && (
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase inline-flex items-center gap-1 ${
                        autoChangeType === 'UPGRADE' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {autoChangeType === 'UPGRADE' ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                        <span>{autoChangeType}</span>
                      </span>
                    )}
                  </div>
                  <select
                    value={selectedPackageDefId}
                    onChange={(e) => setSelectedPackageDefId(e.target.value)}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    {packageDefinitions.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.sessionCount} sessions • Base {formatAED(p.priceAED)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">
                      Checkout Charges (AED)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={offlineCheckoutChargesAED}
                      onChange={(e) => setOfflineCheckoutChargesAED(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">
                      VAT Rate (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={offlineVatRatePercent}
                      onChange={(e) => setOfflineVatRatePercent(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">
                      Checkout Charge Label
                    </label>
                    <input
                      type="text"
                      value={offlineCheckoutChargesLabel}
                      onChange={(e) => setOfflineCheckoutChargesLabel(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">
                      Promo Code (Optional)
                    </label>
                    <input
                      type="text"
                      value={offlinePromoCode}
                      onChange={(e) => setOfflinePromoCode(e.target.value.toUpperCase())}
                      placeholder="WELCOME10"
                      className="w-full p-2 border border-slate-300 rounded-lg font-mono uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Payment Method</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as any)}
                      className="w-full p-2 border border-slate-300 rounded-lg bg-white font-semibold"
                    >
                      <option value="Cash">Cash</option>
                      <option value="Bank Transfer">Bank Transfer (Emirates NBD)</option>
                      <option value="Card">Card Terminal / POS</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Receipt Note (Optional)</label>
                    <input
                      type="text"
                      value={offlineNotes}
                      onChange={(e) => setOfflineNotes(e.target.value)}
                      placeholder="Bank ref or receipt #..."
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {breakdown && (
                  <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 space-y-1 text-[11px]">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Package Base Price:</span>
                      <span className="font-bold text-slate-900">{formatAED(breakdown.basePriceAED)}</span>
                    </div>
                    {breakdown.discountAmountAED > 0 && (
                      <div className="flex justify-between text-emerald-700">
                        <span>Promo Discount ({promoClean}):</span>
                        <span>-{formatAED(breakdown.discountAmountAED)}</span>
                      </div>
                    )}
                    {breakdown.checkoutChargesAED > 0 && (
                      <div className="flex justify-between text-indigo-800">
                        <span>+ {offlineCheckoutChargesLabel || 'Checkout Charges'}:</span>
                        <span>+{formatAED(breakdown.checkoutChargesAED)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-blue-800">
                      <span>+ VAT ({breakdown.vatRatePercent}%):</span>
                      <span>+{formatAED(breakdown.vatAmountAED)}</span>
                    </div>
                    <div className="flex justify-between font-black text-slate-900 pt-1 border-t border-blue-200 text-xs">
                      <span>Total Collected:</span>
                      <span className="text-blue-900">{formatAED(breakdown.totalAmountAED)}</span>
                    </div>
                  </div>
                )}

                <div className="pt-2 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setIsRecordModalOpen(false)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!clientHasPriorPkg && !leadVerified}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg font-bold cursor-pointer"
                  >
                    {clientHasPriorPkg ? 'Record & Apply Upgrade/Downgrade' : 'Record Payment & Allot Package'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Collect / Settle Pending Payment Modal */}
      {settleTargetPay && (() => {
        const settleClient = clients.find((c) => c.id === settleTargetPay.clientId);
        const baseAmt = settleTargetPay.baseAmountAED ?? settleTargetPay.amountAED;
        const discAmt = settleTargetPay.discountAmountAED ?? 0;
        const chargesNum = Math.max(0, Number(settleChargesAED) || 0);
        const vatNum = Math.max(0, Number(settleVatPercent) || 0);
        const breakdown = calculatePackageCheckoutBreakdown({
          basePriceAED: baseAmt,
          discountAmountAED: discAmt,
          checkoutChargesAED: chargesNum,
          vatRatePercent: vatNum,
        });

        return (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 border border-slate-200">
              <div className="flex justify-between items-center pb-3 border-b border-slate-100 mb-4">
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Collect Pending Payment & Activate</h3>
                  <p className="text-[11px] text-slate-500">
                    {settleTargetPay.id} • {settleClient?.fullName || settleTargetPay.clientId} • {settleTargetPay.packageName}
                  </p>
                </div>
                <button onClick={() => setSettleTargetPay(null)} className="text-slate-400 cursor-pointer">
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmSettle} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Payment Method Received</label>
                  <select
                    value={settleMethod}
                    onChange={(e) => setSettleMethod(e.target.value as any)}
                    className="w-full p-2.5 border border-slate-300 rounded-lg bg-white font-semibold"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card POS Terminal</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Checkout Charges (AED)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={settleChargesAED}
                      onChange={(e) => setSettleChargesAED(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">VAT Rate (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={settleVatPercent}
                      onChange={(e) => setSettleVatPercent(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Checkout Charge Label</label>
                  <input
                    type="text"
                    value={settleChargesLabel}
                    onChange={(e) => setSettleChargesLabel(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Transaction Ref (Optional)</label>
                    <input
                      type="text"
                      value={settleRef}
                      onChange={(e) => setSettleRef(e.target.value)}
                      placeholder="Receipt # / Transfer ID"
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Notes (Optional)</label>
                    <input
                      type="text"
                      value={settleNotes}
                      onChange={(e) => setSettleNotes(e.target.value)}
                      placeholder="Collected at reception..."
                      className="w-full p-2 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="bg-emerald-50/80 border border-emerald-200 rounded-xl p-3 space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Base Price:</span>
                    <span className="font-bold">{formatAED(breakdown.basePriceAED)}</span>
                  </div>
                  {breakdown.discountAmountAED > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Discount:</span>
                      <span>-{formatAED(breakdown.discountAmountAED)}</span>
                    </div>
                  )}
                  {breakdown.checkoutChargesAED > 0 && (
                    <div className="flex justify-between text-indigo-800">
                      <span>+ {settleChargesLabel || 'Checkout Charges'}:</span>
                      <span>+{formatAED(breakdown.checkoutChargesAED)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-blue-800">
                    <span>+ VAT ({breakdown.vatRatePercent}%):</span>
                    <span>+{formatAED(breakdown.vatAmountAED)}</span>
                  </div>
                  <div className="flex justify-between font-black text-slate-900 pt-1 border-t border-emerald-200 text-xs">
                    <span>Total to Collect & Activate:</span>
                    <span className="text-emerald-900">{formatAED(breakdown.totalAmountAED)}</span>
                  </div>
                </div>

                <div className="pt-2 flex justify-end space-x-2">
                  <button
                    type="button"
                    onClick={() => setSettleTargetPay(null)}
                    className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold cursor-pointer"
                  >
                    Mark Paid & Activate Plan
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
