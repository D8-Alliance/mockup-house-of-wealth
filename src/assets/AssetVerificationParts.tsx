import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Circle, MapPin, RefreshCw, X } from 'lucide-react';
import { apiClient, apiErrorMessage, KycCheckFinding, RegisteredAsset } from '../services/apiClient';
import { ASSET_STATUS, BUILDING_TITLE_KIND_LABELS, BUILDING_USE_LABELS, documentChecklist, documentLabel, FLOOR_AREA_UNIT_LABELS, LAND_AREA_UNIT_LABELS, LAND_TITLE_TYPE_LABELS, LAND_USE_LABELS, VEHICLE_CATEGORY_LABELS } from './assetLabels';
import { mapLinkUrl } from './LocationPicker';
import { useT } from '../mobile/i18n';

const row = (label: string, value: React.ReactNode) => (
  <div><dt className="text-slate-400 font-bold">{label}</dt><dd className="text-slate-800 dark:text-slate-100 wrap-break-word">{value || '-'}</dd></div>
);

const heading = (title: string) => <h3 className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase">{title}</h3>;
const GRID = 'grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs';
const day = (value: string | undefined) => value?.slice(0, 10) ?? '';
const yesNo = (value: boolean | undefined) => (value ? 'Yes' : 'No');

/** The type's details (land title, vehicle, machine or building) and the map pin, as the owner entered them. */
export const AssetLocationAndTitle: React.FC<{ asset: RegisteredAsset }> = ({ asset }) => {
  const { t } = useT();
  const details = asset.details;
  const land = asset.assetType === 'LAND' ? details : null;
  const vehicle = asset.assetType === 'VEHICLE' ? details : null;
  const machine = asset.assetType === 'MACHINERY' || asset.assetType === 'EQUIPMENT' ? details : null;
  const building = asset.assetType === 'BUILDING' ? details : null;
  const pinned = asset.latitude !== null && asset.longitude !== null;
  if (!details && !pinned) return null;
  return (
    <section className="space-y-2">
      {vehicle && (
        <>
          {heading(t('Vehicle (JPJ VOC)'))}
          <dl className={GRID}>
            {row(t('Registration'), vehicle.registrationNumber)}
            {row(t('Chassis number'), <span className="font-mono">{vehicle.chassisNumber}</span>)}
            {row(t('Engine number'), <span className="font-mono">{vehicle.engineNumber}</span>)}
            {row(t('Make and model'), [vehicle.make, vehicle.model].filter(Boolean).join(' '))}
            {row(t('Year'), vehicle.yearOfManufacture)}
            {row(t('Category'), vehicle.category ? t(VEHICLE_CATEGORY_LABELS[vehicle.category]) : '')}
            {row(t('Road tax expiry'), day(vehicle.roadTaxExpiry))}
            {row(t('Insurance expiry'), day(vehicle.insuranceExpiry))}
            {row(t('PUSPAKOM expiry'), day(vehicle.inspectionExpiry))}
            {row(t('APAD permit'), vehicle.permitNumber)}
            {row(t('Hire purchase'), t(yesNo(vehicle.hirePurchase)))}
          </dl>
        </>
      )}
      {machine && (
        <>
          {heading(t('Machine'))}
          <dl className={GRID}>
            {row(t('Manufacturer'), machine.manufacturer)}
            {row(t('Model'), machine.model)}
            {row(t('Serial number'), <span className="font-mono">{machine.serialNumber}</span>)}
            {row(t('Year'), machine.yearOfManufacture)}
            {row(t('Purchased'), day(machine.purchaseDate))}
            {row(t('Operating hours'), machine.operatingHours)}
            {row(t('JKKP certificate'), machine.requiresDoshCertificate ? `${machine.doshCertificateNumber ?? '?'}, expires ${day(machine.doshCertificateExpiry) || '?'}` : t('Not needed'))}
            {row(t('Hire purchase'), t(yesNo(machine.hirePurchase)))}
          </dl>
        </>
      )}
      {building && (
        <>
          {heading(t('Building'))}
          <dl className={GRID}>
            {row(t('Title'), building.titleKind ? t(BUILDING_TITLE_KIND_LABELS[building.titleKind]) : '')}
            {building.titleKind === 'STRATA'
              ? row(t('Strata title, parcel'), [building.strataTitleNumber, building.parcelNumber && `${t('parcel')} ${building.parcelNumber}`, building.storey && `${t('storey')} ${building.storey}`].filter(Boolean).join(', '))
              : row(t('Title, lot'), [building.titleNumber, building.lotNumber && `${t('lot')} ${building.lotNumber}`, building.parcelNumber && `${t('parcel')} ${building.parcelNumber}`].filter(Boolean).join(', '))}
            {building.titleKind !== 'STRATA' && row(t('Mukim, district, state'), [building.mukim, building.district, building.state].filter(Boolean).join(', '))}
            {row(t('Building'), building.buildingName)}
            {row(t('Use'), building.buildingUse ? t(BUILDING_USE_LABELS[building.buildingUse]) : '')}
            {row(t('Floor area'), building.floorArea !== undefined ? `${building.floorArea.toLocaleString()} ${t(FLOOR_AREA_UNIT_LABELS[building.floorAreaUnit ?? 'SQ_FEET'])}` : '')}
            {row(t('Completed'), building.yearCompleted)}
            {row(t('CCC / CF'), building.completionCertificateNumber)}
            {row(t('Tenants'), building.hasTenants ? building.tenantActivity || 'Yes' : 'None')}
          </dl>
        </>
      )}
      {land && (
        <>
          {heading(t('Land title'))}
          <dl className={GRID}>
            {row(t('Title'), [land.titleType ? t(LAND_TITLE_TYPE_LABELS[land.titleType]).split(' (')[0] : '', land.titleNumber].filter(Boolean).join(' '))}
            {row(t('Lot'), land.lotNumber)}
            {row(t('Mukim, district, state'), [land.mukim, land.district, land.state].filter(Boolean).join(', '))}
            {row(t('Area'), land.areaValue !== undefined ? `${land.areaValue} ${t(LAND_AREA_UNIT_LABELS[land.areaUnit ?? 'HECTARE'])}` : '')}
            {row(t('Land use'), land.landUseCategory ? t(LAND_USE_LABELS[land.landUseCategory]) : '')}
            {row(t('Tenure'), land.tenure === 'LEASEHOLD' ? t('Leasehold to {date}', { date: land.leaseExpiry?.slice(0, 10) ?? '?' }) : land.tenure === 'FREEHOLD' ? t('Freehold') : '')}
            {row(t('Share held'), land.ownershipShare)}
            {row(t('Malay reserve'), land.malayReserve ? 'Yes' : 'No')}
            {land.restrictions && <div className="sm:col-span-3">{row(t('Conditions and restrictions'), land.restrictions)}</div>}
          </dl>
        </>
      )}
      {pinned && (
        <a href={mapLinkUrl(asset.latitude!, asset.longitude!)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 hover:underline">
          <MapPin className="w-3.5 h-3.5" />{t('Map pin:')} {asset.latitude!.toFixed(5)}, {asset.longitude!.toFixed(5)}
        </a>
      )}
    </section>
  );
};

/** Which documents this type of asset needs, and which are already uploaded. */
export const AssetDocumentChecklist: React.FC<{ asset: RegisteredAsset }> = ({ asset }) => {
  const { t } = useT();
  return (
  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
    {documentChecklist(asset.assetType, asset.details).map(({ type, required }) => {
      const present = asset.documents.some((document) => document.documentType === type);
      return (
        <li key={type} className="flex items-center gap-1.5">
          {present ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <Circle className={`w-4 h-4 shrink-0 ${required ? 'text-rose-400' : 'text-slate-300'}`} />}
          <span className={present ? 'text-slate-700 dark:text-slate-200' : 'text-slate-500'}>{t(documentLabel(type, asset.assetType))}</span>
          <span className={`text-[10px] font-bold ${required ? 'text-rose-500' : 'text-slate-400'}`}>{required ? t('required') : t('recommended')}</span>
        </li>
      );
    })}
  </ul>
  );
};

/**
 * Takes a site photo with the back camera and the phone's location, so the reviewer can see the
 * photo was taken at the pinned place. Works on https pages only.
 */
export const SitePhotoCapture: React.FC<{ asset: RegisteredAsset; onUploaded: (asset: RegisteredAsset) => void }> = ({ asset, onUploaded }) => {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState<GeolocationPosition | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setError(null);
    setReady(false);
    navigator.geolocation?.getCurrentPosition((found) => { if (!cancelled) setPosition(found); }, () => { if (!cancelled) setError(t('Location access was blocked: the photo will be saved without a location. Allow location for this site to compare it with the map pin.')); }, { enableHighAccuracy: true, timeout: 20_000 });
    if (!navigator.mediaDevices?.getUserMedia) { setError(t('This browser cannot use the camera. Upload a photo instead.')); return undefined; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } }, audio: false })
      .then((stream) => {
        if (cancelled) { stream.getTracks().forEach((track) => track.stop()); return; }
        streamRef.current = stream;
        if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play().finally(() => setReady(true)); }
      })
      .catch(() => { if (!cancelled) setError(t('The camera could not be started. Allow the camera for this site, or upload a photo instead.')); });
    return () => { cancelled = true; streamRef.current?.getTracks().forEach((track) => track.stop()); streamRef.current = null; };
  }, [open]);

  const take = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const scale = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) { setError(t('The photo could not be taken. Try again.')); return; }
    setBusy(true);
    try {
      const location = position ? { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracyMetres: position.coords.accuracy } : undefined;
      onUploaded(await apiClient.uploadAssetDocument(asset.id, 'SITE_PHOTO', blob, location));
      setOpen(false);
    } catch (cause) {
      setError(apiErrorMessage(cause, t('The photo was not saved.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="px-4 py-2 rounded-xl border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"><Camera className="w-3.5 h-3.5" />{t('Take site photo')}</button>
      {open && (
        <div className="fixed inset-0 z-60 bg-slate-900/80 flex items-center justify-center p-4" onClick={() => setOpen(false)}>
          <div onClick={(event) => event.stopPropagation()} className="w-full max-w-lg bg-white dark:bg-slate-800 rounded-3xl p-5 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">{t('Site photo')}</h3>
              <button type="button" onClick={() => setOpen(false)} title={t('Close')} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <video ref={videoRef} playsInline muted className="w-full aspect-[4/3] object-cover rounded-xl bg-slate-900" aria-label={t('Camera')} />
            <p className="text-[11px] text-slate-500">
              {position ? t('Location: {lat}, {lng} (within about {metres} m)', { lat: position.coords.latitude.toFixed(5), lng: position.coords.longitude.toFixed(5), metres: Math.round(position.coords.accuracy) }) : t('Reading your location…')}
            </p>
            {error && <p className="text-[11px] font-bold text-amber-600">{error}</p>}
            <div className="flex justify-end">
              <button type="button" disabled={!ready || busy} onClick={() => void take()} className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50">{busy ? t('Saving…') : t('Take and save photo')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

const RESULT: Record<KycCheckFinding['result'], { label: string; className: string }> = {
  MATCH: { label: '✓ Matches', className: 'text-emerald-600' },
  MISMATCH: { label: '✗ Does not match', className: 'text-rose-600' },
  NOT_FOUND: { label: '? Not found', className: 'text-amber-600' },
  INFO: { label: 'ℹ Note', className: 'text-slate-500' },
};

/** What the document checks found, other registrations of the same asset (reviewers), and a re-run. */
export const AssetCheckResults: React.FC<{ asset: RegisteredAsset; canReview: boolean; onChanged: (asset: RegisteredAsset) => void }> = ({ asset, canReview, onChanged }) => {
  const { t } = useT();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const findings = asset.checkFindings ?? [];
  const duplicates = asset.duplicates ?? [];
  if (!asset.checkedAt && !duplicates.length && !canReview) return null;
  const issues = findings.filter((finding) => finding.result === 'MISMATCH' || finding.result === 'NOT_FOUND').length;

  const rerun = async () => {
    setRunning(true);
    setError(null);
    try { onChanged(await apiClient.rerunAssetChecks(asset.id)); } catch (cause) { setError(apiErrorMessage(cause, t('The checks could not be run.'))); } finally { setRunning(false); }
  };

  return (
    <section className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-black text-slate-700 dark:text-slate-200 uppercase">{t('Document checks (advisory)')}</h3>
        <div className="flex items-center gap-2">
          {asset.checkedAt && <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${issues ? 'bg-amber-500/10 text-amber-700' : 'bg-emerald-500/10 text-emerald-700'}`}>{issues ? t('{count} to check', { count: issues }) : t('No issues found')}</span>}
          {canReview && asset.status !== 'DRAFT' && <button type="button" disabled={running} onClick={() => void rerun()} className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer disabled:opacity-50"><RefreshCw className={`w-3 h-3 ${running ? 'animate-spin' : ''}`} />{t('Re-run')}</button>}
        </div>
      </div>
      {duplicates.length > 0 && (
        <div className="p-3 rounded-xl border border-rose-300 bg-rose-50 dark:border-rose-800/60 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          <strong>{t('The same asset is also registered by another owner:')}</strong>{' '}
          {duplicates.map((other) => `${other.id} (${other.organisationName}, ${ASSET_STATUS[other.status].label.toLowerCase()})`).join('; ')}. Establish who really owns it before verifying either.
        </div>
      )}
      {!asset.checkedAt && <p className="text-xs text-slate-400">{t('The documents are checked when the asset is submitted.')}</p>}
      {findings.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead><tr className="text-left text-slate-400 uppercase"><th className="py-1 pr-2">{t('Field')}</th><th className="pr-2">{t('Entered')}</th><th className="pr-2">{t('On the document')}</th><th>{t('Result')}</th></tr></thead>
            <tbody>
              {findings.map((finding, index) => (
                <tr key={index} className="border-t border-slate-100 dark:border-slate-700 align-top">
                  <td className="py-1 pr-2"><div className="font-bold text-slate-700 dark:text-slate-200">{finding.field}</div><div className="text-slate-400">{finding.source}</div></td>
                  <td className="pr-2 text-slate-600 dark:text-slate-300 wrap-break-word">{finding.entered ?? '-'}</td>
                  <td className="pr-2 font-mono text-slate-600 dark:text-slate-300 wrap-break-word">{finding.found ?? (finding.result === 'MATCH' ? t('same as entered') : '-')}</td>
                  <td className={`font-bold whitespace-nowrap ${RESULT[finding.result].className}`}>{t(RESULT[finding.result].label)}{finding.note && <div className="font-normal text-slate-500 whitespace-normal max-w-64">{finding.note}</div>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {asset.checkedAt && <p className="text-[10px] text-slate-400">{t("Checked {time}. These signals support the review; the decision is the reviewer's. Text is read from PDFs (including scans) and photos; a blurred or dark page may not be read and must be checked by eye.", { time: asset.checkedAt.slice(0, 16).replace('T', ' ') })}</p>}
      {error && <p className="text-xs font-bold text-rose-600">{error}</p>}
    </section>
  );
};
