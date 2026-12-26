import React, { useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import {
  Client,
  Lead,
  LeadSource,
  LeadStage,
  WhatsAppMessageCategory,
} from '../../types';
import {
  calculatePackageCheckoutBreakdown,
  formatAED,
  formatDubaiDate,
  formatDubaiDateTime,
  formatReadableDate,
  getCurrentDubaiMonthInfo,
  getCurrentDubaiYMD,
  isBirthdayMonth,
  isBirthdayToday,
  parseDobMonthDay,
} from '../../utils/dubaiTime';
import {
  buildWaMeUrl,
  testWhatsAppApiConnection,
  WhatsAppTestResult,
} from '../../services/whatsappApi';
import {
  AlertTriangle,
  Cake,
  Calendar,
  Check,
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  ExternalLink,
  Gift,
  History,
  KeyRound,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';

const LEAD_SOURCES: LeadSource[] = [
  'Instagram',
  'Website',
  'Referral',
  'Walk-In',
  'WhatsApp',
  'Facebook',
  'Other',
];

const LEAD_STAGES: LeadStage[] = [
  'New',
  'Contacted',
  'Trial Scheduled',
  'Proposal Sent',
  'Converted',
  'Lost',
];

const STAGE_STYLES: Record<LeadStage, string> = {
  New: 'bg-blue-100 text-blue-800 border-blue-200',
  Contacted: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  'Trial Scheduled': 'bg-amber-100 text-amber-800 border-amber-200',
  'Proposal Sent': 'bg-purple-100 text-purple-800 border-purple-200',
  Converted: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  Lost: 'bg-slate-100 text-slate-600 border-slate-200',
};

interface RecipientContext {
  recipientType: 'lead' | 'client';
  recipientId: string;
  recipientName: string;
  phoneNumber: string;
  dateOfBirth?: string;
  existingPromoCode?: string;
}

export const LeadsModule: React.FC = () => {
  const {
    currentUser,
    leads,
    clients,
    trainers,
    packageDefinitions,
    clientPackages,
    whatsappLogs,
    settings,
    updateSettings,
    addLead,
    updateLead,
    deleteLead,
    convertLeadToClient,
    ensureBirthdayMonthPromoCode,
    sendWhatsAppMessageAction,
    recordWhatsAppWebFallback,
    validatePromoCode,
  } = useApp();

  const [activeSubTab, setActiveSubTab] = useState<'pipeline' | 'birthdays' | 'logs' | 'api-settings'>('pipeline');
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'ALL' | LeadStage>('ALL');
  const [sourceFilter, setSourceFilter] = useState<'ALL' | LeadSource>('ALL');
  const [birthdayFilter, setBirthdayFilter] = useState<'ALL' | 'TODAY' | 'MONTH'>('ALL');
  const [bannerFeedback, setBannerFeedback] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  // Lead Add/Edit Modal State
  const [isLeadModalOpen, setIsLeadModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [leadForm, setLeadForm] = useState({
    fullName: '',
    email: '',
    whatsappNumber: '+97150',
    dateOfBirth: '',
    communityName: 'Palm Jumeirah',
    source: 'Instagram' as LeadSource,
    stage: 'New' as LeadStage,
    fitnessGoal: '',
    interestedPackageId: '',
    assignedTrainerId: '',
    followUpDate: formatDubaiDate(new Date()),
    notes: '',
  });

  // Inline Delete Confirmation State
  const [confirmDeleteLeadId, setConfirmDeleteLeadId] = useState<string | null>(null);

  // Convert Lead to Client Modal State
  const [convertTargetLead, setConvertTargetLead] = useState<Lead | null>(null);
  const [convertForm, setConvertForm] = useState({
    assignedTrainerId: trainers[0]?.id || '',
    residentialAddress: '',
    email: '',
    password: 'Dubai2026!',
    dateOfBirth: '1990-01-01',
    gender: 'Prefer not to say' as Client['gender'],
    allotInitialPackage: true,
    packageDefId: packageDefinitions.find((p) => p.status === 'Active')?.id || packageDefinitions[0]?.id || '',
    activationMode: 'PAID' as 'PAID' | 'DUE',
    paymentMethod: 'Cash' as 'Card' | 'Cash' | 'Bank Transfer' | 'Stripe',
    promoCode: '',
    checkoutChargesAED: Number(settings.defaultCheckoutChargeAED ?? 0),
    checkoutChargesLabel: settings.defaultCheckoutChargeLabel || 'Checkout & Registration Fee',
    vatRatePercent: Number(settings.vatRatePercent ?? 5),
  });

  // WhatsApp Composer Modal State
  const [composerRecipient, setComposerRecipient] = useState<RecipientContext | null>(null);
  const [composerCategory, setComposerCategory] = useState<WhatsAppMessageCategory>('lead_followup');
  const [composerPhone, setComposerPhone] = useState('');
  const [composerMessage, setComposerMessage] = useState('');
  const [composerPromoCode, setComposerPromoCode] = useState<string | undefined>(undefined);
  const [composerUseTemplate, setComposerUseTemplate] = useState(false);
  const [composerTemplateName, setComposerTemplateName] = useState('');
  const [isSendingWhatsApp, setIsSendingWhatsApp] = useState(false);
  const [composerResult, setComposerResult] = useState<{
    success: boolean;
    missingCredentials?: boolean;
    waMeUrl: string;
    message: string;
  } | null>(null);

  // Bulk Birthday Send State
  const [isBulkSending, setIsBulkSending] = useState(false);

  // Log Filters
  const [logSearch, setLogSearch] = useState('');
  const [logCategoryFilter, setLogCategoryFilter] = useState<'ALL' | WhatsAppMessageCategory>('ALL');

  // WhatsApp API Settings Form State
  const [waSettingsForm, setWaSettingsForm] = useState({
    whatsappApiEnabled: Boolean(settings.whatsappApiEnabled),
    whatsappPhoneNumberId: settings.whatsappPhoneNumberId || '',
    whatsappAccessToken: settings.whatsappAccessToken || '',
    whatsappApiVersion: settings.whatsappApiVersion || 'v21.0',
    whatsappDefaultCountryCode: settings.whatsappDefaultCountryCode || '971',
    birthdayOfferDiscountPercent: settings.birthdayOfferDiscountPercent ?? 15,
    birthdayWishTemplate:
      settings.birthdayWishTemplate ||
      'Happy Birthday {name}! 🎉🎂 Wishing you a wonderful year ahead filled with health, energy, and strength! — {company}',
    birthdayOfferTemplate:
      settings.birthdayOfferTemplate ||
      'Happy Birthday Month {name}! 🎁 Celebrate your {month} birthday with an exclusive {discount}% OFF any personal training package at {company}! Use code {offerCode} during checkout before {validUntil}.',
  });
  const [showWaToken, setShowWaToken] = useState(false);
  const [testingWaApi, setTestingWaApi] = useState(false);
  const [waTestResult, setWaTestResult] = useState<WhatsAppTestResult | null>(null);
  const [waSettingsSaved, setWaSettingsSaved] = useState(false);

  const dubaiToday = getCurrentDubaiYMD();
  const dubaiMonth = getCurrentDubaiMonthInfo();
  const currentYear = dubaiToday.year;
  const discountPct = Math.max(1, Math.min(90, Number(settings.birthdayOfferDiscountPercent || 15)));
  const isApiConfigured = Boolean(
    settings.whatsappPhoneNumberId?.trim() && settings.whatsappAccessToken?.trim()
  );

  // Combined Birthday Directory (Leads + Clients)
  const birthdayDirectory = useMemo(() => {
    type BirthdayPerson = {
      key: string;
      recipientType: 'lead' | 'client';
      id: string;
      fullName: string;
      whatsappNumber: string;
      email?: string;
      dateOfBirth: string;
      day: number;
      month: number;
      isToday: boolean;
      wishSentThisYear: boolean;
      offerSentThisYear: boolean;
      birthdayPromoCode?: string;
      stageOrStatus: string;
      communityName?: string;
    };

    const people: BirthdayPerson[] = [];

    for (const lead of leads) {
      if (!lead.dateOfBirth || !isBirthdayMonth(lead.dateOfBirth)) continue;
      const md = parseDobMonthDay(lead.dateOfBirth);
      if (!md) continue;
      people.push({
        key: `lead:${lead.id}`,
        recipientType: 'lead',
        id: lead.id,
        fullName: lead.fullName,
        whatsappNumber: lead.whatsappNumber,
        email: lead.email,
        dateOfBirth: lead.dateOfBirth,
        day: md.day,
        month: md.month,
        isToday: isBirthdayToday(lead.dateOfBirth),
        wishSentThisYear: lead.lastBirthdayWishYear === currentYear,
        offerSentThisYear: lead.lastBirthdayOfferYear === currentYear,
        birthdayPromoCode: lead.birthdayPromoCode,
        stageOrStatus: lead.stage,
        communityName: lead.communityName,
      });
    }

    for (const client of clients) {
      if (!client.dateOfBirth || !isBirthdayMonth(client.dateOfBirth)) continue;
      const md = parseDobMonthDay(client.dateOfBirth);
      if (!md) continue;
      people.push({
        key: `client:${client.id}`,
        recipientType: 'client',
        id: client.id,
        fullName: client.fullName,
        whatsappNumber: client.whatsappNumber,
        email: client.email,
        dateOfBirth: client.dateOfBirth,
        day: md.day,
        month: md.month,
        isToday: isBirthdayToday(client.dateOfBirth),
        wishSentThisYear: client.lastBirthdayWishYear === currentYear,
        offerSentThisYear: client.lastBirthdayOfferYear === currentYear,
        birthdayPromoCode: client.birthdayPromoCode,
        stageOrStatus: client.status,
        communityName: client.communityName,
      });
    }

    return people.sort((a, b) => {
      if (a.isToday && !b.isToday) return -1;
      if (!a.isToday && b.isToday) return 1;
      return a.day - b.day;
    });
  }, [leads, clients, currentYear]);

  const birthdaysToday = useMemo(
    () => birthdayDirectory.filter((p) => p.isToday),
    [birthdayDirectory]
  );

  // Message template builders
  const buildTemplateMessage = (
    category: WhatsAppMessageCategory,
    recipient: RecipientContext,
    promoCode?: string
  ): string => {
    const company = settings.companyName || 'Waiter Walk Fitness';
    const firstName = recipient.recipientName.trim().split(/\s+/)[0] || recipient.recipientName;

    if (category === 'birthday_wish') {
      const tpl =
        settings.birthdayWishTemplate ||
        'Happy Birthday {name}! 🎉🎂 Wishing you a wonderful year ahead filled with health, energy, and strength! — {company}';
      return tpl
        .replace(/\{name\}/g, recipient.recipientName)
        .replace(/\{firstName\}/g, firstName)
        .replace(/\{company\}/g, company);
    }

    if (category === 'birthday_month_offer') {
      const tpl =
        settings.birthdayOfferTemplate ||
        'Happy Birthday Month {name}! 🎁 Celebrate your {month} birthday with an exclusive {discount}% OFF any personal training package at {company}! Use code {offerCode} during checkout before {validUntil}.';
      return tpl
        .replace(/\{name\}/g, recipient.recipientName)
        .replace(/\{firstName\}/g, firstName)
        .replace(/\{company\}/g, company)
        .replace(/\{month\}/g, dubaiMonth.monthName)
        .replace(/\{discount\}/g, String(discountPct))
        .replace(/\{offerCode\}/g, promoCode || 'BDAY15')
        .replace(/\{validUntil\}/g, formatReadableDate(dubaiMonth.lastDay) || dubaiMonth.lastDay);
    }

    if (category === 'lead_followup') {
      return `Hi ${firstName}! 👋 Thank you for connecting with ${company} in Dubai. We would love to help you reach your fitness goals with a personalized 1-on-1 training plan at your home or community gym. Would you like to book a complimentary trial consultation this week?`;
    }

    return `Hi ${firstName}, greeting from ${company}! `;
  };

  // Filtered Leads
  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      const matchesSearch =
        !q ||
        lead.fullName.toLowerCase().includes(q) ||
        lead.id.toLowerCase().includes(q) ||
        lead.whatsappNumber.toLowerCase().includes(q) ||
        (lead.email || '').toLowerCase().includes(q) ||
        (lead.communityName || '').toLowerCase().includes(q) ||
        (lead.fitnessGoal || '').toLowerCase().includes(q);
      const matchesStage = stageFilter === 'ALL' || lead.stage === stageFilter;
      const matchesSource = sourceFilter === 'ALL' || lead.source === sourceFilter;
      const matchesBirthday =
        birthdayFilter === 'ALL' ||
        (birthdayFilter === 'TODAY' && isBirthdayToday(lead.dateOfBirth)) ||
        (birthdayFilter === 'MONTH' && isBirthdayMonth(lead.dateOfBirth));

      return matchesSearch && matchesStage && matchesSource && matchesBirthday;
    });
  }, [leads, searchQuery, stageFilter, sourceFilter, birthdayFilter]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return whatsappLogs.filter((log) => {
      const matchesCat = logCategoryFilter === 'ALL' || log.category === logCategoryFilter;
      const matchesSearch =
        !q ||
        log.recipientName.toLowerCase().includes(q) ||
        log.phoneNumber.toLowerCase().includes(q) ||
        log.messageText.toLowerCase().includes(q) ||
        (log.promoCode || '').toLowerCase().includes(q);
      return matchesCat && matchesSearch;
    });
  }, [whatsappLogs, logSearch, logCategoryFilter]);

  // Lead Modal Handlers
  const openAddLeadModal = () => {
    setEditingLead(null);
    setLeadForm({
      fullName: '',
      email: '',
      whatsappNumber: '+97150',
      dateOfBirth: '',
      communityName: 'Palm Jumeirah',
      source: 'Instagram',
      stage: 'New',
      fitnessGoal: '',
      interestedPackageId: packageDefinitions[0]?.id || '',
      assignedTrainerId: trainers[0]?.id || '',
      followUpDate: formatDubaiDate(new Date()),
      notes: '',
    });
    setIsLeadModalOpen(true);
  };

  const openEditLeadModal = (lead: Lead) => {
    setEditingLead(lead);
    setLeadForm({
      fullName: lead.fullName,
      email: lead.email || '',
      whatsappNumber: lead.whatsappNumber,
      dateOfBirth: lead.dateOfBirth || '',
      communityName: lead.communityName || 'Palm Jumeirah',
      source: lead.source,
      stage: lead.stage,
      fitnessGoal: lead.fitnessGoal || '',
      interestedPackageId: lead.interestedPackageId || '',
      assignedTrainerId: lead.assignedTrainerId || '',
      followUpDate: lead.followUpDate || '',
      notes: lead.notes || '',
    });
    setIsLeadModalOpen(true);
  };

  const handleSaveLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadForm.fullName.trim() || !leadForm.whatsappNumber.trim()) return;

    if (editingLead) {
      updateLead(editingLead.id, {
        fullName: leadForm.fullName,
        email: leadForm.email || undefined,
        whatsappNumber: leadForm.whatsappNumber,
        dateOfBirth: leadForm.dateOfBirth || undefined,
        communityName: leadForm.communityName || undefined,
        source: leadForm.source,
        stage: leadForm.stage,
        fitnessGoal: leadForm.fitnessGoal || undefined,
        interestedPackageId: leadForm.interestedPackageId || undefined,
        assignedTrainerId: leadForm.assignedTrainerId || undefined,
        followUpDate: leadForm.followUpDate || undefined,
        notes: leadForm.notes || undefined,
      });
      setBannerFeedback({ type: 'success', text: `Updated lead ${leadForm.fullName}.` });
    } else {
      const created = addLead({
        fullName: leadForm.fullName,
        email: leadForm.email || undefined,
        whatsappNumber: leadForm.whatsappNumber,
        dateOfBirth: leadForm.dateOfBirth || undefined,
        communityName: leadForm.communityName || undefined,
        source: leadForm.source,
        stage: leadForm.stage,
        fitnessGoal: leadForm.fitnessGoal || undefined,
        interestedPackageId: leadForm.interestedPackageId || undefined,
        assignedTrainerId: leadForm.assignedTrainerId || undefined,
        followUpDate: leadForm.followUpDate || undefined,
        notes: leadForm.notes || undefined,
      });
      setBannerFeedback({ type: 'success', text: `Lead ${created.fullName} (${created.id}) added to pipeline.` });
    }
    setIsLeadModalOpen(false);
  };

  // Convert Modal Handlers
  const openConvertModal = (lead: Lead) => {
    setConvertTargetLead(lead);
    const defaultPkgId =
      lead.interestedPackageId ||
      packageDefinitions.find((p) => p.status === 'Active')?.id ||
      packageDefinitions[0]?.id ||
      '';
    setConvertForm({
      assignedTrainerId: lead.assignedTrainerId || trainers[0]?.id || '',
      residentialAddress: lead.communityName || 'Dubai, UAE',
      email: lead.email || `${lead.id.toLowerCase()}@client.waiterwalk.ae`,
      password: 'Dubai2026!',
      dateOfBirth: lead.dateOfBirth || '1990-01-01',
      gender: 'Prefer not to say',
      allotInitialPackage: Boolean(defaultPkgId),
      packageDefId: defaultPkgId,
      activationMode: 'PAID',
      paymentMethod: 'Cash',
      promoCode: lead.birthdayPromoCode || '',
      checkoutChargesAED: Number(settings.defaultCheckoutChargeAED ?? 0),
      checkoutChargesLabel: settings.defaultCheckoutChargeLabel || 'Checkout & Registration Fee',
      vatRatePercent: Number(settings.vatRatePercent ?? 5),
    });
  };

  const handleConfirmConvert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTargetLead) return;
    const res = convertLeadToClient(convertTargetLead.id, {
      assignedTrainerId: convertForm.assignedTrainerId,
      residentialAddress: convertForm.residentialAddress,
      email: convertForm.email,
      password: convertForm.password,
      dateOfBirth: convertForm.dateOfBirth,
      gender: convertForm.gender,
      initialAllotment:
        convertForm.allotInitialPackage && convertForm.packageDefId
          ? {
              packageDefId: convertForm.packageDefId,
              activationMode: convertForm.activationMode,
              paymentMethod: convertForm.paymentMethod,
              promoCode: convertForm.promoCode.trim() || undefined,
              checkoutChargesAED: Number(convertForm.checkoutChargesAED) || 0,
              checkoutChargesLabel: convertForm.checkoutChargesLabel.trim() || 'Checkout Charges',
              vatRatePercent: Number(convertForm.vatRatePercent ?? 5),
              notes: `Initial allotment upon converting lead ${convertTargetLead.id}`,
            }
          : undefined,
    });
    setBannerFeedback({
      type: res.success ? 'success' : 'error',
      text: res.message,
    });
    setConvertTargetLead(null);
  };

  // WhatsApp Composer Handlers
  const openWhatsAppComposer = (
    recipient: RecipientContext,
    initialCategory: WhatsAppMessageCategory = 'lead_followup'
  ) => {
    let generatedCode = recipient.existingPromoCode;
    if (initialCategory === 'birthday_month_offer') {
      const promo = ensureBirthdayMonthPromoCode(
        recipient.recipientType,
        recipient.recipientId,
        recipient.recipientName
      );
      generatedCode = promo.code;
    }

    setComposerRecipient(recipient);
    setComposerCategory(initialCategory);
    setComposerPhone(recipient.phoneNumber);
    setComposerPromoCode(generatedCode);
    setComposerMessage(buildTemplateMessage(initialCategory, recipient, generatedCode));
    setComposerUseTemplate(false);
    setComposerTemplateName('');
    setComposerResult(null);
  };

  const handleSwitchComposerCategory = (nextCat: WhatsAppMessageCategory) => {
    if (!composerRecipient) return;
    let code = composerPromoCode;
    if (nextCat === 'birthday_month_offer') {
      const promo = ensureBirthdayMonthPromoCode(
        composerRecipient.recipientType,
        composerRecipient.recipientId,
        composerRecipient.recipientName
      );
      code = promo.code;
    } else {
      code = undefined;
    }
    setComposerCategory(nextCat);
    setComposerPromoCode(code);
    setComposerMessage(buildTemplateMessage(nextCat, composerRecipient, code));
    setComposerResult(null);
  };

  const handleSendWhatsAppNow = async () => {
    if (!composerRecipient || isSendingWhatsApp) return;
    setIsSendingWhatsApp(true);
    setComposerResult(null);

    const res = await sendWhatsAppMessageAction({
      recipientType: composerRecipient.recipientType,
      recipientId: composerRecipient.recipientId,
      recipientName: composerRecipient.recipientName,
      phoneNumber: composerPhone,
      category: composerCategory,
      messageText: composerMessage,
      promoCode: composerPromoCode,
      useTemplate: composerUseTemplate,
      templateName: composerTemplateName || undefined,
    });

    setIsSendingWhatsApp(false);
    setComposerResult({
      success: res.success,
      missingCredentials: res.missingCredentials,
      waMeUrl: res.waMeUrl,
      message: res.message,
    });

    if (res.success) {
      setBannerFeedback({
        type: 'success',
        text: `WhatsApp message sent via Cloud API to ${composerRecipient.recipientName} (${composerPhone})!`,
      });
    }
  };

  const handleBulkSendBirthdayCategory = async (category: 'birthday_wish' | 'birthday_month_offer') => {
    const targets =
      category === 'birthday_wish'
        ? birthdaysToday.filter((p) => !p.wishSentThisYear && p.whatsappNumber)
        : birthdayDirectory.filter((p) => !p.offerSentThisYear && p.whatsappNumber);

    if (targets.length === 0) {
      setBannerFeedback({
        type: 'warning',
        text:
          category === 'birthday_wish'
            ? 'All today birthday wishes have already been dispatched.'
            : `All ${dubaiMonth.monthName} birthday month offers have already been sent.`,
      });
      return;
    }

    if (!isApiConfigured) {
      setBannerFeedback({
        type: 'warning',
        text: 'Configure Meta WhatsApp Cloud API credentials in the "WhatsApp API & Templates" tab to run automated bulk dispatches, or click individual recipients to send via WhatsApp Web.',
      });
      setActiveSubTab('api-settings');
      return;
    }

    setIsBulkSending(true);
    let sentCount = 0;
    let failCount = 0;

    for (const person of targets) {
      const ctx: RecipientContext = {
        recipientType: person.recipientType,
        recipientId: person.id,
        recipientName: person.fullName,
        phoneNumber: person.whatsappNumber,
        dateOfBirth: person.dateOfBirth,
        existingPromoCode: person.birthdayPromoCode,
      };

      let promoCode: string | undefined;
      if (category === 'birthday_month_offer') {
        const promo = ensureBirthdayMonthPromoCode(
          person.recipientType,
          person.id,
          person.fullName
        );
        promoCode = promo.code;
      }

      const msg = buildTemplateMessage(category, ctx, promoCode);
      const res = await sendWhatsAppMessageAction({
        recipientType: person.recipientType,
        recipientId: person.id,
        recipientName: person.fullName,
        phoneNumber: person.whatsappNumber,
        category,
        messageText: msg,
        promoCode,
      });

      if (res.success) sentCount += 1;
      else failCount += 1;
    }

    setIsBulkSending(false);
    setBannerFeedback({
      type: failCount === 0 ? 'success' : 'warning',
      text: `Bulk dispatch finished: ${sentCount} sent via WhatsApp API${failCount > 0 ? `, ${failCount} failed (check WhatsApp Logs)` : ''}.`,
    });
  };

  // WhatsApp API Settings Handlers
  const handleSaveWhatsAppSettings = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({
      whatsappApiEnabled: waSettingsForm.whatsappApiEnabled,
      whatsappPhoneNumberId: waSettingsForm.whatsappPhoneNumberId.trim(),
      whatsappAccessToken: waSettingsForm.whatsappAccessToken.trim(),
      whatsappApiVersion: waSettingsForm.whatsappApiVersion.trim() || 'v21.0',
      whatsappDefaultCountryCode: waSettingsForm.whatsappDefaultCountryCode.trim() || '971',
      birthdayOfferDiscountPercent: Number(waSettingsForm.birthdayOfferDiscountPercent) || 15,
      birthdayWishTemplate: waSettingsForm.birthdayWishTemplate,
      birthdayOfferTemplate: waSettingsForm.birthdayOfferTemplate,
    });
    setWaSettingsSaved(true);
    setTimeout(() => setWaSettingsSaved(false), 3000);
  };

  const handleTestWhatsAppConnection = async () => {
    setTestingWaApi(true);
    setWaTestResult(null);
    const res = await testWhatsAppApiConnection({
      phoneNumberId: waSettingsForm.whatsappPhoneNumberId.trim(),
      accessToken: waSettingsForm.whatsappAccessToken.trim(),
      apiVersion: waSettingsForm.whatsappApiVersion.trim() || 'v21.0',
    });
    setTestingWaApi(false);
    setWaTestResult(res);
  };

  if (currentUser?.role !== 'admin') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
        Lead Management & WhatsApp CRM is restricted to Administrators.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 text-white p-6 rounded-3xl shadow-xl border border-emerald-500/30 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="bg-emerald-400 text-slate-950 font-black text-[10px] px-2.5 py-0.5 rounded-full uppercase tracking-wider flex items-center gap-1">
              <MessageSquare className="w-3 h-3" />
              WHATSAPP CLOUD API & LEAD CRM
            </span>
            <span
              className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                isApiConfigured
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40'
                  : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
              }`}
            >
              {isApiConfigured ? 'WhatsApp API Configured' : 'API Credentials Pending (wa.me Ready)'}
            </span>
          </div>
          <h2 className="text-2xl font-black text-white">Lead Management & Birthday Offers Hub</h2>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Capture prospects, track follow-ups, send WhatsApp SMS via Meta WhatsApp Cloud API, celebrate client & lead birthdays, and auto-issue {discountPct}% birthday-month promo offers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab('api-settings')}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 font-bold text-xs flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span>WhatsApp API Config</span>
          </button>
          <button
            type="button"
            onClick={openAddLeadModal}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs shadow-lg flex items-center space-x-1.5 transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add New Lead</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3.5">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Total Leads</div>
          <div className="text-2xl font-black text-slate-900 mt-1">{leads.length}</div>
          <div className="text-[11px] text-blue-700 font-semibold mt-0.5">
            {leads.filter((l) => l.stage !== 'Converted' && l.stage !== 'Lost').length} active in pipeline
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
          <div className="text-[11px] font-bold text-slate-500 uppercase">Converted</div>
          <div className="text-2xl font-black text-emerald-700 mt-1">
            {leads.filter((l) => l.stage === 'Converted').length}
          </div>
          <div className="text-[11px] text-slate-500 font-medium mt-0.5">Joined as PT clients</div>
        </div>

        <button
          type="button"
          onClick={() => setActiveSubTab('birthdays')}
          className="bg-gradient-to-br from-pink-50 to-rose-50 p-4 rounded-2xl border border-pink-200 shadow-xs text-left hover:shadow-md transition-shadow cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-rose-700 uppercase">Birthdays Today</span>
            <Cake className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-2xl font-black text-rose-900 mt-1">{birthdaysToday.length}</div>
          <div className="text-[11px] text-rose-700 font-semibold mt-0.5">Send birthday wish</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('birthdays')}
          className="bg-gradient-to-br from-amber-50 to-orange-50 p-4 rounded-2xl border border-amber-200 shadow-xs text-left hover:shadow-md transition-shadow cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-800 uppercase">{dubaiMonth.monthName} Birthdays</span>
            <Gift className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-900 mt-1">{birthdayDirectory.length}</div>
          <div className="text-[11px] text-amber-800 font-semibold mt-0.5">{discountPct}% Birthday Month Offer</div>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('logs')}
          className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs text-left hover:shadow-md transition-shadow cursor-pointer col-span-2 md:col-span-1"
        >
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase">WhatsApp Sent</span>
            <Send className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-1">
            {whatsappLogs.filter((l) => l.status !== 'Failed').length}
          </div>
          <div className="text-[11px] text-slate-500 font-medium mt-0.5">
            {whatsappLogs.length} total dispatch logs
          </div>
        </button>
      </div>

      {/* Feedback Banner */}
      {bannerFeedback && (
        <div
          className={`px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-semibold shadow-xs ${
            bannerFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : bannerFeedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex items-center space-x-2">
            {bannerFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>{bannerFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBannerFeedback(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-1.5 flex flex-wrap gap-2 shadow-xs">
        <button
          type="button"
          onClick={() => setActiveSubTab('pipeline')}
          className={`py-2.5 px-4 rounded-xl text-xs font-black flex items-center space-x-2 transition-all cursor-pointer ${
            activeSubTab === 'pipeline'
              ? 'bg-blue-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Lead Pipeline ({leads.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('birthdays')}
          className={`py-2.5 px-4 rounded-xl text-xs font-black flex items-center space-x-2 transition-all cursor-pointer ${
            activeSubTab === 'birthdays'
              ? 'bg-rose-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Cake className="w-4 h-4" />
          <span>Birthdays & {dubaiMonth.monthName} Offers ({birthdayDirectory.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('logs')}
          className={`py-2.5 px-4 rounded-xl text-xs font-black flex items-center space-x-2 transition-all cursor-pointer ${
            activeSubTab === 'logs'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <History className="w-4 h-4" />
          <span>WhatsApp SMS Logs ({whatsappLogs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveSubTab('api-settings')}
          className={`py-2.5 px-4 rounded-xl text-xs font-black flex items-center space-x-2 transition-all cursor-pointer ${
            activeSubTab === 'api-settings'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <KeyRound className="w-4 h-4" />
          <span>WhatsApp API & Birthday Templates</span>
        </button>
      </div>

      {/* TAB 1: LEAD PIPELINE */}
      {activeSubTab === 'pipeline' && (
        <div className="space-y-4">
          {/* Stage Quick Filter Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setStageFilter('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                stageFilter === 'ALL'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              All ({leads.length})
            </button>
            {LEAD_STAGES.map((st) => {
              const count = leads.filter((l) => l.stage === st).length;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStageFilter(st)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                    stageFilter === st
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {st} ({count})
                </button>
              );
            })}
          </div>

          {/* Search & Filter Controls */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
              <input
                type="text"
                placeholder="Search leads by name, phone, email, goal..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value as 'ALL' | LeadSource)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">All Lead Sources</option>
              {LEAD_SOURCES.map((src) => (
                <option key={src} value={src}>
                  Source: {src}
                </option>
              ))}
            </select>

            <select
              value={birthdayFilter}
              onChange={(e) => setBirthdayFilter(e.target.value as 'ALL' | 'TODAY' | 'MONTH')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-blue-600"
            >
              <option value="ALL">All Birthdays</option>
              <option value="TODAY">Birthdays Today</option>
              <option value="MONTH">{dubaiMonth.monthName} Birthday Month</option>
            </select>
          </div>

          {/* Lead Cards Grid */}
          {filteredLeads.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center space-y-3">
              <Users className="w-10 h-10 text-slate-300 mx-auto" />
              <div className="text-sm font-bold text-slate-700">No leads in your pipeline yet</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Add prospects with their WhatsApp number and date of birth to send follow-ups, birthday wishes, and monthly birthday promo offers directly via WhatsApp API.
              </p>
              <button
                type="button"
                onClick={openAddLeadModal}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs inline-flex items-center space-x-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add First Lead</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredLeads.map((lead) => {
                const trainer = trainers.find((t) => t.id === lead.assignedTrainerId);
                const pkg = packageDefinitions.find((p) => p.id === lead.interestedPackageId);
                const bdayToday = isBirthdayToday(lead.dateOfBirth);
                const bdayMonth = isBirthdayMonth(lead.dateOfBirth);

                return (
                  <div
                    key={lead.id}
                    className={`bg-white rounded-2xl border-2 p-5 flex flex-col justify-between space-y-4 shadow-xs hover:shadow-md transition-all ${
                      bdayToday ? 'border-rose-300 bg-rose-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 className="font-black text-slate-900 text-base truncate">{lead.fullName}</h3>
                            {bdayToday && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-200 px-2 py-0.5 rounded-full">
                                <Cake className="w-3 h-3" />
                                <span>Birthday Today!</span>
                              </span>
                            )}
                            {!bdayToday && bdayMonth && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full">
                                <Gift className="w-3 h-3" />
                                <span>Birthday Month</span>
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <span className="font-mono text-[10px] font-bold text-blue-900 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                              {lead.id}
                            </span>
                            <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded">
                              {lead.source}
                            </span>
                          </div>
                        </div>

                        <select
                          value={lead.stage}
                          onChange={(e) => updateLead(lead.id, { stage: e.target.value as LeadStage })}
                          className={`text-[11px] font-extrabold px-2.5 py-1 rounded-xl border cursor-pointer ${STAGE_STYLES[lead.stage]}`}
                        >
                          {LEAD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5 text-xs text-slate-600">
                        <div className="flex items-center space-x-2">
                          <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="font-mono font-semibold text-slate-800">{lead.whatsappNumber}</span>
                        </div>
                        {lead.email && (
                          <div className="flex items-center space-x-2">
                            <Mail className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                            <span className="truncate">{lead.email}</span>
                          </div>
                        )}
                        {lead.communityName && (
                          <div className="flex items-center space-x-2">
                            <MapPin className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                            <span>{lead.communityName}</span>
                          </div>
                        )}
                        {lead.dateOfBirth && (
                          <div className="flex items-center space-x-2">
                            <Cake className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                            <span>DOB: {formatReadableDate(lead.dateOfBirth) || lead.dateOfBirth}</span>
                          </div>
                        )}
                        {lead.followUpDate && (
                          <div className="flex items-center space-x-2">
                            <Calendar className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>Follow-up: {lead.followUpDate}</span>
                          </div>
                        )}
                      </div>

                      {(lead.fitnessGoal || pkg || trainer || lead.notes) && (
                        <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80 text-[11px] space-y-1">
                          {lead.fitnessGoal && (
                            <div>
                              <span className="font-bold text-slate-700">Goal:</span> {lead.fitnessGoal}
                            </div>
                          )}
                          {pkg && (
                            <div>
                              <span className="font-bold text-slate-700">Interested:</span> {pkg.name}
                            </div>
                          )}
                          {trainer && (
                            <div>
                              <span className="font-bold text-slate-700">Assigned Coach:</span> {trainer.fullName}
                            </div>
                          )}
                          {lead.notes && (
                            <div className="text-slate-600 italic truncate" title={lead.notes}>
                              {lead.notes}
                            </div>
                          )}
                        </div>
                      )}

                      {lead.birthdayPromoCode && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 text-[11px] font-bold text-amber-900 flex items-center justify-between">
                          <span className="flex items-center gap-1">
                            <Tag className="w-3.5 h-3.5 text-amber-600" />
                            <span>Birthday Offer Code:</span>
                          </span>
                          <span className="font-mono">{lead.birthdayPromoCode}</span>
                        </div>
                      )}

                      {lead.convertedClientId && (() => {
                        const convertedPkgs = clientPackages.filter((p) => p.clientId === lead.convertedClientId);
                        const latestPkg = convertedPkgs[0];
                        return (
                          <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-[11px] font-bold text-emerald-900 space-y-1">
                            <div className="flex items-center gap-1.5">
                              <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>Converted to Client {lead.convertedClientId}</span>
                            </div>
                            <div className="text-[10px] font-semibold text-emerald-800">
                              {latestPkg
                                ? `Package: ${latestPkg.packageName} (${latestPkg.status}) — Upgrade / Downgrade Only`
                                : 'No initial package yet — Ready for Initial Package Allotment in Packages'}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    {/* Action Bar */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            openWhatsAppComposer(
                              {
                                recipientType: 'lead',
                                recipientId: lead.id,
                                recipientName: lead.fullName,
                                phoneNumber: lead.whatsappNumber,
                                dateOfBirth: lead.dateOfBirth,
                                existingPromoCode: lead.birthdayPromoCode,
                              },
                              bdayToday ? 'birthday_wish' : bdayMonth ? 'birthday_month_offer' : 'lead_followup'
                            )
                          }
                          className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs py-2 px-3 rounded-xl flex items-center justify-center space-x-1.5 shadow-xs transition-colors cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>Send WhatsApp</span>
                        </button>

                        {(bdayToday || bdayMonth) && (
                          <button
                            type="button"
                            onClick={() =>
                              openWhatsAppComposer(
                                {
                                  recipientType: 'lead',
                                  recipientId: lead.id,
                                  recipientName: lead.fullName,
                                  phoneNumber: lead.whatsappNumber,
                                  dateOfBirth: lead.dateOfBirth,
                                  existingPromoCode: lead.birthdayPromoCode,
                                },
                                'birthday_month_offer'
                              )
                            }
                            className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl flex items-center space-x-1 shadow-xs cursor-pointer"
                            title="Send Birthday Month Offer"
                          >
                            <Gift className="w-3.5 h-3.5" />
                            <span>Offer</span>
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        {!lead.convertedClientId ? (
                          <button
                            type="button"
                            onClick={() => openConvertModal(lead)}
                            className="flex-1 py-1.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl font-bold text-[11px] flex items-center justify-center space-x-1 transition-colors cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>Convert to Client</span>
                          </button>
                        ) : (
                          <span className="flex-1 text-[10px] text-slate-400 font-semibold">
                            Client active in database
                          </span>
                        )}

                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => openEditLeadModal(lead)}
                            className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg border border-slate-200 cursor-pointer"
                            title="Edit Lead"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>

                          {confirmDeleteLeadId === lead.id ? (
                            <div className="flex items-center space-x-1">
                              <button
                                type="button"
                                onClick={() => {
                                  deleteLead(lead.id);
                                  setConfirmDeleteLeadId(null);
                                }}
                                className="px-2 py-1 bg-red-600 text-white rounded-lg text-[10px] font-bold cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLeadId(null)}
                                className="px-2 py-1 bg-slate-100 text-slate-600 rounded-lg text-[10px] font-bold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLeadId(lead.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-lg border border-red-200 cursor-pointer"
                              title="Delete Lead"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BIRTHDAYS & BIRTHDAY MONTH OFFERS */}
      {activeSubTab === 'birthdays' && (
        <div className="space-y-6">
          {/* Action Header */}
          <div className="bg-gradient-to-r from-rose-600 via-pink-600 to-amber-600 text-white p-6 rounded-3xl shadow-lg flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-black uppercase tracking-wider text-rose-100">
                {dubaiMonth.monthName} {dubaiMonth.year} • Birthday Celebration Engine
              </div>
              <h3 className="text-xl font-black mt-0.5">
                Birthday Wishes & Exclusive {discountPct}% Birthday Month Offers
              </h3>
              <p className="text-xs text-rose-100 mt-1 max-w-2xl">
                Automatically detects both Leads and Clients born in {dubaiMonth.monthName}. Sending a Birthday Month Offer generates a personalized active promo code valid from {dubaiMonth.firstDay} to {dubaiMonth.lastDay}.
              </p>
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                disabled={isBulkSending}
                onClick={() => handleBulkSendBirthdayCategory('birthday_wish')}
                className="px-4 py-2.5 bg-white text-rose-700 hover:bg-rose-50 font-black text-xs rounded-xl shadow-md flex items-center space-x-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Cake className="w-4 h-4" />
                <span>{isBulkSending ? 'Sending...' : `Send Today's Wishes (${birthdaysToday.filter((p) => !p.wishSentThisYear).length})`}</span>
              </button>
              <button
                type="button"
                disabled={isBulkSending}
                onClick={() => handleBulkSendBirthdayCategory('birthday_month_offer')}
                className="px-4 py-2.5 bg-slate-950 text-amber-300 hover:bg-slate-900 font-black text-xs rounded-xl shadow-md flex items-center space-x-1.5 transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Gift className="w-4 h-4" />
                <span>Send {dubaiMonth.monthName} Offers ({birthdayDirectory.filter((p) => !p.offerSentThisYear).length})</span>
              </button>
            </div>
          </div>

          {/* Today's Birthdays Spotlight */}
          <div className="bg-white rounded-2xl border border-rose-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-rose-100 pb-3">
              <h4 className="font-extrabold text-slate-900 text-base flex items-center space-x-2">
                <Cake className="w-5 h-5 text-rose-600" />
                <span>Birthdays Today ({formatReadableDate(formatDubaiDate(new Date()))})</span>
              </h4>
              <span className="text-xs font-bold text-rose-700 bg-rose-50 px-3 py-1 rounded-full border border-rose-200">
                {birthdaysToday.length} Today
              </span>
            </div>

            {birthdaysToday.length === 0 ? (
              <div className="text-center py-6 text-xs text-slate-500">
                No leads or clients have a birthday today. Check the full {dubaiMonth.monthName} list below to send birthday-month offers!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {birthdaysToday.map((person) => (
                  <div
                    key={person.key}
                    className="p-4 rounded-2xl border-2 border-rose-200 bg-rose-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900 text-sm">{person.fullName}</span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase ${
                            person.recipientType === 'client'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-purple-100 text-purple-800'
                          }`}
                        >
                          {person.recipientType}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 font-mono mt-1">{person.whatsappNumber}</div>
                      <div className="flex items-center gap-2 mt-1.5 text-[10px] font-bold">
                        {person.wishSentThisYear && (
                          <span className="text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                            Wish Sent {currentYear}
                          </span>
                        )}
                        {person.offerSentThisYear && (
                          <span className="text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                            Offer Sent ({person.birthdayPromoCode})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppComposer(
                            {
                              recipientType: person.recipientType,
                              recipientId: person.id,
                              recipientName: person.fullName,
                              phoneNumber: person.whatsappNumber,
                              dateOfBirth: person.dateOfBirth,
                              existingPromoCode: person.birthdayPromoCode,
                            },
                            'birthday_wish'
                          )
                        }
                        className="px-3 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5 cursor-pointer"
                      >
                        <Cake className="w-3.5 h-3.5" />
                        <span>Birthday Wish</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openWhatsAppComposer(
                            {
                              recipientType: person.recipientType,
                              recipientId: person.id,
                              recipientName: person.fullName,
                              phoneNumber: person.whatsappNumber,
                              dateOfBirth: person.dateOfBirth,
                              existingPromoCode: person.birthdayPromoCode,
                            },
                            'birthday_month_offer'
                          )
                        }
                        className="px-3 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl flex items-center space-x-1.5 cursor-pointer"
                      >
                        <Gift className="w-3.5 h-3.5" />
                        <span>Send {discountPct}% Offer</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* All Birthdays This Month */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h4 className="font-extrabold text-slate-900 text-base">
                  All {dubaiMonth.monthName} Birthday Month Contacts ({birthdayDirectory.length})
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Send birthday month {discountPct}% discount codes redeemable at checkout throughout {dubaiMonth.monthName}.
                </p>
              </div>
            </div>

            {birthdayDirectory.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No leads or clients have a birthday in {dubaiMonth.monthName}. Add a lead or client with a {dubaiMonth.monthName} date of birth to activate birthday wishes & offers.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900 text-white text-[11px] uppercase tracking-wider">
                      <th className="py-3 px-4">Person</th>
                      <th className="py-3 px-4">Type</th>
                      <th className="py-3 px-4">Birthday</th>
                      <th className="py-3 px-4">WhatsApp</th>
                      <th className="py-3 px-4">Birthday Offer Code</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {birthdayDirectory.map((person) => (
                      <tr key={person.key} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900">{person.fullName}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{person.id}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`text-[10px] font-extrabold px-2.5 py-0.5 rounded-full uppercase ${
                              person.recipientType === 'client'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {person.recipientType}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-800">
                            {dubaiMonth.monthName.slice(0, 3)} {String(person.day).padStart(2, '0')}
                          </div>
                          {person.isToday ? (
                            <span className="text-[10px] font-extrabold text-rose-600">Today!</span>
                          ) : person.day > dubaiToday.day ? (
                            <span className="text-[10px] text-slate-500">In {person.day - dubaiToday.day} day(s)</span>
                          ) : (
                            <span className="text-[10px] text-slate-400">Earlier this month</span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700">{person.whatsappNumber}</td>
                        <td className="py-3 px-4">
                          {person.birthdayPromoCode ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold bg-amber-100 text-amber-900 px-2.5 py-1 rounded-lg border border-amber-200">
                              <Tag className="w-3 h-3" />
                              {person.birthdayPromoCode}
                            </span>
                          ) : (
                            <span className="text-slate-400 italic text-[11px]">Generated on send</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                openWhatsAppComposer(
                                  {
                                    recipientType: person.recipientType,
                                    recipientId: person.id,
                                    recipientName: person.fullName,
                                    phoneNumber: person.whatsappNumber,
                                    dateOfBirth: person.dateOfBirth,
                                    existingPromoCode: person.birthdayPromoCode,
                                  },
                                  'birthday_wish'
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer border ${
                                person.wishSentThisYear
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                              }`}
                            >
                              <Cake className="w-3.5 h-3.5" />
                              <span>{person.wishSentThisYear ? 'Wish Sent' : 'Send Wish'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                openWhatsAppComposer(
                                  {
                                    recipientType: person.recipientType,
                                    recipientId: person.id,
                                    recipientName: person.fullName,
                                    phoneNumber: person.whatsappNumber,
                                    dateOfBirth: person.dateOfBirth,
                                    existingPromoCode: person.birthdayPromoCode,
                                  },
                                  'birthday_month_offer'
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer border ${
                                person.offerSentThisYear
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600'
                              }`}
                            >
                              <Gift className="w-3.5 h-3.5" />
                              <span>{person.offerSentThisYear ? 'Offer Sent' : `Send ${discountPct}% Offer`}</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: WHATSAPP MESSAGE LOGS */}
      {activeSubTab === 'logs' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-extrabold text-slate-900 text-base">WhatsApp API & Dispatch Logs</h3>
              <p className="text-xs text-slate-500">
                Complete delivery history for lead follow-ups, birthday wishes, and birthday-month offers.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search logs..."
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white"
                />
              </div>
              <select
                value={logCategoryFilter}
                onChange={(e) => setLogCategoryFilter(e.target.value as 'ALL' | WhatsAppMessageCategory)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-xl bg-white"
              >
                <option value="ALL">All Categories</option>
                <option value="lead_followup">Lead Follow-Up</option>
                <option value="birthday_wish">Birthday Wish</option>
                <option value="birthday_month_offer">Birthday Month Offer</option>
                <option value="custom">Custom</option>
              </select>
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="text-center py-10 text-xs text-slate-400">
              No WhatsApp messages logged yet.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLogs.map((log) => {
                const waFallbackUrl = buildWaMeUrl(
                  log.phoneNumber,
                  log.messageText,
                  settings.whatsappDefaultCountryCode || '971'
                );
                return (
                  <div
                    key={log.id}
                    className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-black text-slate-900">{log.recipientName}</span>
                        <span className="font-mono text-[11px] text-slate-500">{log.phoneNumber}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 uppercase">
                          {log.category.replace(/_/g, ' ')}
                        </span>
                        {log.promoCode && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-100 text-amber-900">
                            {log.promoCode}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                            log.status === 'Sent' || log.status === 'Opened WhatsApp'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-800'
                          }`}
                        >
                          {log.status} ({log.deliveryMethod === 'whatsapp_cloud_api' ? 'Cloud API' : 'wa.me'})
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {formatDubaiDateTime(log.sentAt)}
                        </span>
                      </div>
                    </div>

                    <div className="bg-white p-3 rounded-xl border border-slate-200 text-slate-700 leading-relaxed">
                      {log.messageText}
                    </div>

                    {(log.apiMessageId || log.errorMessage) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        {log.apiMessageId && (
                          <span className="font-mono text-emerald-700">
                            Meta Message ID: {log.apiMessageId}
                          </span>
                        )}
                        {log.errorMessage && (
                          <span className="text-red-700 font-semibold">{log.errorMessage}</span>
                        )}
                        {log.status === 'Failed' && (
                          <a
                            href={waFallbackUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              recordWhatsAppWebFallback({
                                recipientType: log.recipientType,
                                recipientId: log.recipientId,
                                recipientName: log.recipientName,
                                phoneNumber: log.phoneNumber,
                                category: log.category,
                                messageText: log.messageText,
                                promoCode: log.promoCode,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Send via WhatsApp Web</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: WHATSAPP API & BIRTHDAY TEMPLATES */}
      {activeSubTab === 'api-settings' && (
        <form onSubmit={handleSaveWhatsAppSettings} className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-6 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="font-extrabold text-slate-900 text-base flex items-center space-x-2">
                <MessageSquare className="w-5 h-5 text-emerald-600" />
                <span>Meta WhatsApp Cloud API Configuration</span>
              </h3>
              <p className="text-slate-500 mt-0.5">
                Connect your official WhatsApp Business Cloud API credentials to dispatch SMS directly from the admin panel.
              </p>
            </div>
            <label className="flex items-center space-x-2 cursor-pointer bg-slate-50 px-3 py-2 rounded-xl border border-slate-200">
              <input
                type="checkbox"
                checked={waSettingsForm.whatsappApiEnabled}
                onChange={(e) =>
                  setWaSettingsForm({ ...waSettingsForm, whatsappApiEnabled: e.target.checked })
                }
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span className="font-bold text-slate-800">Enable Cloud API Dispatch</span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                WhatsApp Phone Number ID
              </label>
              <input
                type="text"
                placeholder="e.g. 482910472910384"
                value={waSettingsForm.whatsappPhoneNumberId}
                onChange={(e) =>
                  setWaSettingsForm({ ...waSettingsForm, whatsappPhoneNumberId: e.target.value })
                }
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono text-xs"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Permanent / System Access Token
              </label>
              <div className="relative">
                <input
                  type={showWaToken ? 'text' : 'password'}
                  placeholder="EAAG..."
                  value={waSettingsForm.whatsappAccessToken}
                  onChange={(e) =>
                    setWaSettingsForm({ ...waSettingsForm, whatsappAccessToken: e.target.value })
                  }
                  className="w-full p-2.5 pr-10 border border-slate-300 rounded-xl font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowWaToken(!showWaToken)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  {showWaToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Meta Graph API Version
              </label>
              <input
                type="text"
                value={waSettingsForm.whatsappApiVersion}
                onChange={(e) =>
                  setWaSettingsForm({ ...waSettingsForm, whatsappApiVersion: e.target.value })
                }
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono text-xs"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Default Country Calling Code
              </label>
              <input
                type="text"
                placeholder="971"
                value={waSettingsForm.whatsappDefaultCountryCode}
                onChange={(e) =>
                  setWaSettingsForm({ ...waSettingsForm, whatsappDefaultCountryCode: e.target.value })
                }
                className="w-full p-2.5 border border-slate-300 rounded-xl font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-slate-50 border border-slate-200 rounded-2xl">
            <div>
              <div className="font-bold text-slate-900">Verify WhatsApp Cloud API Connection</div>
              <div className="text-[11px] text-slate-500">
                Calls Meta Graph API to verify your Phone Number ID and Access Token before sending messages.
              </div>
            </div>
            <button
              type="button"
              disabled={testingWaApi}
              onClick={handleTestWhatsAppConnection}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{testingWaApi ? 'Testing Connection...' : 'Test WhatsApp API'}</span>
            </button>
          </div>

          {waTestResult && (
            <div
              className={`p-3.5 rounded-xl border text-xs ${
                waTestResult.success
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-red-50 border-red-200 text-red-900'
              }`}
            >
              <div className="font-bold">{waTestResult.message}</div>
              {waTestResult.success && waTestResult.qualityRating && (
                <div className="text-[11px] mt-0.5">
                  Quality Rating: {waTestResult.qualityRating} • Phone: {waTestResult.displayPhoneNumber}
                </div>
              )}
            </div>
          )}

          {/* Birthday Wish & Birthday Month Offer Templates */}
          <div className="pt-4 border-t border-slate-100 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="font-extrabold text-slate-900 text-sm flex items-center space-x-2">
                <Sparkles className="w-4 h-4 text-rose-500" />
                <span>Birthday Wish & Birthday Month Offer Automation</span>
              </h4>
            </div>

            <div className="max-w-xs">
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Birthday Month Promo Discount (%)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={waSettingsForm.birthdayOfferDiscountPercent}
                onChange={(e) =>
                  setWaSettingsForm({
                    ...waSettingsForm,
                    birthdayOfferDiscountPercent: parseInt(e.target.value, 10) || 15,
                  })
                }
                className="w-full p-2.5 border border-slate-300 rounded-xl font-bold"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Birthday Wish Message Template
              </label>
              <textarea
                rows={3}
                value={waSettingsForm.birthdayWishTemplate}
                onChange={(e) =>
                  setWaSettingsForm({ ...waSettingsForm, birthdayWishTemplate: e.target.value })
                }
                className="w-full p-3 border border-slate-300 rounded-xl"
              />
              <span className="text-[10px] text-slate-500">
                Available variables: {'{name}'}, {'{firstName}'}, {'{company}'}
              </span>
            </div>

            <div>
              <label className="block font-bold text-slate-700 uppercase mb-1">
                Birthday Month Offer Message Template
              </label>
              <textarea
                rows={3}
                value={waSettingsForm.birthdayOfferTemplate}
                onChange={(e) =>
                  setWaSettingsForm({ ...waSettingsForm, birthdayOfferTemplate: e.target.value })
                }
                className="w-full p-3 border border-slate-300 rounded-xl"
              />
              <span className="text-[10px] text-slate-500">
                Available variables: {'{name}'}, {'{firstName}'}, {'{month}'}, {'{discount}'}, {'{offerCode}'}, {'{validUntil}'}, {'{company}'}
              </span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            {waSettingsSaved && (
              <span className="text-emerald-700 font-bold flex items-center gap-1">
                <Check className="w-4 h-4" />
                Saved to cloud settings!
              </span>
            )}
            <button
              type="submit"
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold rounded-xl shadow-md cursor-pointer"
            >
              Save WhatsApp & Birthday Settings
            </button>
          </div>
        </form>
      )}

      {/* ADD / EDIT LEAD MODAL */}
      {isLeadModalOpen && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-slate-900 text-white p-5 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <UserPlus className="w-5 h-5 text-emerald-400" />
                <h3 className="font-black text-base">{editingLead ? 'Edit Lead Record' : 'Add New Lead'}</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsLeadModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLead} className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={leadForm.fullName}
                    onChange={(e) => setLeadForm({ ...leadForm, fullName: e.target.value })}
                    placeholder="e.g. Sarah Al Mansoor"
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">WhatsApp Number *</label>
                  <input
                    type="text"
                    required
                    value={leadForm.whatsappNumber}
                    onChange={(e) => setLeadForm({ ...leadForm, whatsappNumber: e.target.value })}
                    placeholder="+971501234567"
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Email Address</label>
                  <input
                    type="email"
                    value={leadForm.email}
                    onChange={(e) => setLeadForm({ ...leadForm, email: e.target.value })}
                    placeholder="lead@example.com"
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">
                    Date of Birth (For Birthday Wishes & Offers)
                  </label>
                  <input
                    type="date"
                    value={leadForm.dateOfBirth}
                    onChange={(e) => setLeadForm({ ...leadForm, dateOfBirth: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Lead Source</label>
                  <select
                    value={leadForm.source}
                    onChange={(e) => setLeadForm({ ...leadForm, source: e.target.value as LeadSource })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                  >
                    {LEAD_SOURCES.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Pipeline Stage</label>
                  <select
                    value={leadForm.stage}
                    onChange={(e) => setLeadForm({ ...leadForm, stage: e.target.value as LeadStage })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                  >
                    {LEAD_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Dubai Community</label>
                  <input
                    type="text"
                    value={leadForm.communityName}
                    onChange={(e) => setLeadForm({ ...leadForm, communityName: e.target.value })}
                    placeholder="Palm Jumeirah, Marina..."
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Follow-Up Date</label>
                  <input
                    type="date"
                    value={leadForm.followUpDate}
                    onChange={(e) => setLeadForm({ ...leadForm, followUpDate: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Interested Package</label>
                  <select
                    value={leadForm.interestedPackageId}
                    onChange={(e) => setLeadForm({ ...leadForm, interestedPackageId: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="">Select package (optional)</option>
                    {packageDefinitions.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} ({pkg.sessionCount} sessions)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Assigned Trainer</label>
                  <select
                    value={leadForm.assignedTrainerId}
                    onChange={(e) => setLeadForm({ ...leadForm, assignedTrainerId: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="">Unassigned</option>
                    {trainers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Fitness Goal</label>
                <input
                  type="text"
                  value={leadForm.fitnessGoal}
                  onChange={(e) => setLeadForm({ ...leadForm, fitnessGoal: e.target.value })}
                  placeholder="e.g. Weight loss, strength & posture..."
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={leadForm.notes}
                  onChange={(e) => setLeadForm({ ...leadForm, notes: e.target.value })}
                  placeholder="Call outcome, preferred training schedule..."
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              <div className="pt-2 flex justify-end space-x-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsLeadModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-md cursor-pointer"
                >
                  {editingLead ? 'Save Lead Changes' : 'Save New Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONVERT LEAD TO CLIENT MODAL */}
      {convertTargetLead && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full max-h-[92vh] overflow-y-auto border border-slate-200">
            <div className="bg-blue-700 text-white p-5 flex items-center justify-between sticky top-0 z-10">
              <div className="flex items-center space-x-2">
                <UserCheck className="w-5 h-5" />
                <div>
                  <h3 className="font-black text-base">Convert Lead to Client & Initial Allotment</h3>
                  <p className="text-[11px] text-blue-100">
                    Package allotment unlocks upon lead conversion; VAT & checkout charges apply separately.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConvertTargetLead(null)}
                className="text-blue-100 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmConvert} className="p-6 space-y-4 text-xs">
              <div className="bg-blue-50 border border-blue-200 p-3 rounded-xl flex items-center justify-between">
                <div>
                  <div className="font-bold text-blue-950">{convertTargetLead.fullName}</div>
                  <div className="text-blue-800 font-mono text-[11px]">{convertTargetLead.whatsappNumber}</div>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white text-blue-800 border border-blue-200">
                  {convertTargetLead.id}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Client Portal Email *</label>
                  <input
                    type="email"
                    required
                    value={convertForm.email}
                    onChange={(e) => setConvertForm({ ...convertForm, email: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Initial Portal Password *</label>
                  <input
                    type="text"
                    required
                    value={convertForm.password}
                    onChange={(e) => setConvertForm({ ...convertForm, password: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={convertForm.dateOfBirth}
                    onChange={(e) => setConvertForm({ ...convertForm, dateOfBirth: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Assigned Trainer</label>
                  <select
                    value={convertForm.assignedTrainerId}
                    onChange={(e) => setConvertForm({ ...convertForm, assignedTrainerId: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                  >
                    <option value="">Select Trainer</option>
                    {trainers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Residential Address</label>
                <input
                  type="text"
                  value={convertForm.residentialAddress}
                  onChange={(e) => setConvertForm({ ...convertForm, residentialAddress: e.target.value })}
                  className="w-full p-2.5 border border-slate-300 rounded-xl"
                />
              </div>

              {/* Optional Initial Package Allotment on Lead Conversion */}
              <div className="border-t border-slate-200 pt-4 space-y-3">
                <label className="flex items-center justify-between p-3 rounded-xl bg-emerald-50 border border-emerald-200 cursor-pointer">
                  <div>
                    <div className="font-extrabold text-emerald-950">Allot Initial Training Package Now</div>
                    <div className="text-[11px] text-emerald-800">
                      Link package, payment record, checkout charges, and VAT immediately upon conversion.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={convertForm.allotInitialPackage}
                    onChange={(e) => setConvertForm({ ...convertForm, allotInitialPackage: e.target.checked })}
                    className="w-4 h-4 rounded text-emerald-600"
                  />
                </label>

                {convertForm.allotInitialPackage && (() => {
                  const selectedDef = packageDefinitions.find((p) => p.id === convertForm.packageDefId);
                  const promoValidation =
                    selectedDef && convertForm.promoCode.trim()
                      ? validatePromoCode(convertForm.promoCode.trim(), selectedDef.priceAED, selectedDef.id)
                      : null;
                  const discountAmt = promoValidation?.isValid ? promoValidation.discountAmountAED : 0;
                  const breakdown = calculatePackageCheckoutBreakdown({
                    basePriceAED: selectedDef?.priceAED || 0,
                    discountAmountAED: discountAmt,
                    checkoutChargesAED: Number(convertForm.checkoutChargesAED) || 0,
                    vatRatePercent: Number(convertForm.vatRatePercent ?? 5),
                  });

                  return (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">Select Initial Package *</label>
                        <select
                          value={convertForm.packageDefId}
                          onChange={(e) => setConvertForm({ ...convertForm, packageDefId: e.target.value })}
                          className="w-full p-2.5 border border-slate-300 rounded-xl bg-white font-bold"
                          required={convertForm.allotInitialPackage}
                        >
                          {packageDefinitions.map((pkg) => (
                            <option key={pkg.id} value={pkg.id}>
                              {pkg.name} ({pkg.sessionCount} sessions • Base {formatAED(pkg.priceAED)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block font-bold text-slate-700 uppercase mb-1">Checkout Charges (AED)</label>
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={convertForm.checkoutChargesAED}
                            onChange={(e) =>
                              setConvertForm({
                                ...convertForm,
                                checkoutChargesAED: Math.max(0, Number(e.target.value) || 0),
                              })
                            }
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 uppercase mb-1">Charge Label</label>
                          <input
                            type="text"
                            value={convertForm.checkoutChargesLabel}
                            onChange={(e) => setConvertForm({ ...convertForm, checkoutChargesLabel: e.target.value })}
                            placeholder="Registration / Processing"
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 uppercase mb-1">VAT (%)</label>
                          <input
                            type="number"
                            min={0}
                            max={50}
                            step="0.5"
                            value={convertForm.vatRatePercent}
                            onChange={(e) =>
                              setConvertForm({ ...convertForm, vatRatePercent: Number(e.target.value) || 0 })
                            }
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block font-bold text-slate-700 uppercase mb-1">Promo Code (Optional)</label>
                          <input
                            type="text"
                            value={convertForm.promoCode}
                            onChange={(e) =>
                              setConvertForm({ ...convertForm, promoCode: e.target.value.toUpperCase() })
                            }
                            placeholder="e.g. WELCOME10"
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white font-mono uppercase"
                          />
                          {convertForm.promoCode.trim() && promoValidation && (
                            <div
                              className={`text-[10px] font-bold mt-1 ${
                                promoValidation.isValid ? 'text-emerald-700' : 'text-red-600'
                              }`}
                            >
                              {promoValidation.isValid
                                ? `Applied: -${formatAED(promoValidation.discountAmountAED)}`
                                : promoValidation.errorMessage}
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="block font-bold text-slate-700 uppercase mb-1">Payment Status</label>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConvertForm({ ...convertForm, activationMode: 'PAID' })}
                              className={`py-2 px-2 rounded-xl border font-bold text-[11px] cursor-pointer ${
                                convertForm.activationMode === 'PAID'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              Paid Now
                            </button>
                            <button
                              type="button"
                              onClick={() => setConvertForm({ ...convertForm, activationMode: 'DUE' })}
                              className={`py-2 px-2 rounded-xl border font-bold text-[11px] cursor-pointer ${
                                convertForm.activationMode === 'DUE'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              Pending Due
                            </button>
                          </div>
                        </div>
                      </div>

                      {convertForm.activationMode === 'PAID' && (
                        <div>
                          <label className="block font-bold text-slate-700 uppercase mb-1">Payment Method</label>
                          <div className="flex flex-wrap gap-3">
                            {(['Cash', 'Bank Transfer', 'Card'] as const).map((m) => (
                              <label key={m} className="flex items-center space-x-1.5 cursor-pointer font-semibold">
                                <input
                                  type="radio"
                                  checked={convertForm.paymentMethod === m}
                                  onChange={() => setConvertForm({ ...convertForm, paymentMethod: m })}
                                />
                                <span>{m}</span>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}

                      {selectedDef && (
                        <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-1 text-[11px]">
                          <div className="flex justify-between text-slate-600">
                            <span>Package Base Price (excl. VAT):</span>
                            <span className="font-bold text-slate-900">{formatAED(breakdown.basePriceAED)}</span>
                          </div>
                          {breakdown.discountAmountAED > 0 && (
                            <div className="flex justify-between text-purple-700 font-semibold">
                              <span>Promo Discount:</span>
                              <span>-{formatAED(breakdown.discountAmountAED)}</span>
                            </div>
                          )}
                          {breakdown.checkoutChargesAED > 0 && (
                            <div className="flex justify-between text-purple-800 font-semibold">
                              <span>+ {convertForm.checkoutChargesLabel || 'Checkout Charges'}:</span>
                              <span>+{formatAED(breakdown.checkoutChargesAED)}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-blue-800 font-semibold">
                            <span>+ {breakdown.vatRatePercent}% UAE VAT:</span>
                            <span>+{formatAED(breakdown.vatAmountAED)}</span>
                          </div>
                          <div className="flex justify-between text-xs font-black text-slate-950 pt-1.5 border-t border-slate-200">
                            <span>Total Checkout Payable:</span>
                            <span className="text-blue-900">{formatAED(breakdown.totalAmountAED)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="pt-2 flex justify-end space-x-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setConvertTargetLead(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-md cursor-pointer"
                >
                  {convertForm.allotInitialPackage ? 'Convert Lead & Allot Package' : 'Create Client Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WHATSAPP API SMS COMPOSER MODAL */}
      {composerRecipient && (
        <div className="fixed inset-0 z-[60] overflow-y-auto bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden border border-emerald-200">
            <div className="bg-emerald-700 text-white p-5 flex items-center justify-between">
              <div className="flex items-center space-x-2.5">
                <MessageSquare className="w-5 h-5" />
                <div>
                  <h3 className="font-black text-base">Send WhatsApp SMS</h3>
                  <p className="text-[11px] text-emerald-100">
                    To {composerRecipient.recipientName} ({composerRecipient.recipientType.toUpperCase()})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setComposerRecipient(null)}
                className="text-emerald-100 hover:text-white p-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              {/* Message Type Selector */}
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1.5">Message Preset</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSwitchComposerCategory('lead_followup')}
                    className={`py-2 px-2 rounded-xl font-bold text-[11px] border cursor-pointer ${
                      composerCategory === 'lead_followup'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Follow-Up
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchComposerCategory('birthday_wish')}
                    className={`py-2 px-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1 cursor-pointer ${
                      composerCategory === 'birthday_wish'
                        ? 'bg-rose-600 text-white border-rose-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Cake className="w-3 h-3" />
                    <span>Birthday Wish</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchComposerCategory('birthday_month_offer')}
                    className={`py-2 px-2 rounded-xl font-bold text-[11px] border flex items-center justify-center gap-1 cursor-pointer ${
                      composerCategory === 'birthday_month_offer'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    <Gift className="w-3 h-3" />
                    <span>{discountPct}% Offer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchComposerCategory('custom')}
                    className={`py-2 px-2 rounded-xl font-bold text-[11px] border cursor-pointer ${
                      composerCategory === 'custom'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Custom SMS
                  </button>
                </div>
              </div>

              {composerPromoCode && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center justify-between">
                  <div className="flex items-center space-x-2 text-amber-900 font-bold">
                    <Tag className="w-4 h-4 text-amber-600" />
                    <span>Active Birthday Month Promo Attached ({discountPct}% OFF):</span>
                  </div>
                  <span className="font-mono font-black text-amber-950 bg-white px-2.5 py-1 rounded border border-amber-300">
                    {composerPromoCode}
                  </span>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">
                  Recipient WhatsApp Number
                </label>
                <input
                  type="text"
                  value={composerPhone}
                  onChange={(e) => setComposerPhone(e.target.value)}
                  className="w-full p-2.5 border border-slate-300 rounded-xl font-mono"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700 uppercase">WhatsApp Message Text</label>
                  <span className="text-[10px] text-slate-400">{composerMessage.length} chars</span>
                </div>
                <textarea
                  rows={5}
                  value={composerMessage}
                  onChange={(e) => setComposerMessage(e.target.value)}
                  className="w-full p-3 border border-slate-300 rounded-xl leading-relaxed"
                />
              </div>

              {/* Optional Approved Meta Template Toggle */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2">
                <label className="flex items-center space-x-2 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={composerUseTemplate}
                    onChange={(e) => setComposerUseTemplate(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Use Approved Meta WhatsApp Template (required outside 24h window)</span>
                </label>
                {composerUseTemplate && (
                  <input
                    type="text"
                    placeholder="Approved template name (e.g. hello_world or birthday_offer)"
                    value={composerTemplateName}
                    onChange={(e) => setComposerTemplateName(e.target.value)}
                    className="w-full p-2 border border-slate-300 rounded-lg font-mono text-xs bg-white"
                  />
                )}
              </div>

              {composerResult && (
                <div
                  className={`p-3.5 rounded-2xl border space-y-2.5 ${
                    composerResult.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <div className="font-bold">{composerResult.message}</div>
                  {!composerResult.success && (
                    <div className="flex flex-wrap gap-2">
                      <a
                        href={composerResult.waMeUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() =>
                          recordWhatsAppWebFallback({
                            recipientType: composerRecipient.recipientType,
                            recipientId: composerRecipient.recipientId,
                            recipientName: composerRecipient.recipientName,
                            phoneNumber: composerPhone,
                            category: composerCategory,
                            messageText: composerMessage,
                            promoCode: composerPromoCode,
                          })
                        }
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open & Send via WhatsApp Web</span>
                      </a>

                      {composerResult.missingCredentials && (
                        <button
                          type="button"
                          onClick={() => {
                            setComposerRecipient(null);
                            setActiveSubTab('api-settings');
                          }}
                          className="px-3 py-2 bg-slate-900 text-white font-bold rounded-xl cursor-pointer"
                        >
                          Configure WhatsApp API
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-2 flex flex-wrap justify-between items-center gap-2 border-t border-slate-100">
                <a
                  href={buildWaMeUrl(
                    composerPhone,
                    composerMessage,
                    settings.whatsappDefaultCountryCode || '971'
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    recordWhatsAppWebFallback({
                      recipientType: composerRecipient.recipientType,
                      recipientId: composerRecipient.recipientId,
                      recipientName: composerRecipient.recipientName,
                      phoneNumber: composerPhone,
                      category: composerCategory,
                      messageText: composerMessage,
                      promoCode: composerPromoCode,
                    })
                  }
                  className="px-3 py-2 border border-emerald-300 text-emerald-700 hover:bg-emerald-50 rounded-xl font-bold inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>WhatsApp Web Link</span>
                </a>

                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => setComposerRecipient(null)}
                    className="px-4 py-2 border border-slate-300 rounded-xl text-slate-700 font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={isSendingWhatsApp}
                    onClick={handleSendWhatsAppNow}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-md flex items-center space-x-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isSendingWhatsApp ? 'Sending via API...' : 'Send via WhatsApp API'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
