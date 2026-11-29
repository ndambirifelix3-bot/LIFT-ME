// Turns database / function error codes into plain-English messages.
const MESSAGES: Record<string, string> = {
  not_signed_in: 'Please log in again.',
  account_suspended: 'Your account is suspended. Please contact support.',
  role_already_chosen: 'You have already chosen how you use Lift Me.',
  role_not_allowed: 'That option is not available.',
  quote_expired: 'That price has expired. Please get a new price.',
  quote_already_used: 'That price was already used. Please get a new price.',
  quote_not_found: 'We could not find that price. Please try again.',
  active_ride_exists: 'You already have a ride in progress.',
  ride_no_longer_available: 'Another driver took this ride.',
  no_offer_for_this_ride: 'This request is no longer available to you.',
  driver_not_approved: 'Your driver account is not approved yet.',
  driver_offline: 'Go online to accept rides.',
  driver_has_active_ride: 'Finish your current trip first.',
  transition_not_allowed: 'That step is not possible right now. Pull down to refresh.',
  cannot_cancel_during_trip: 'A trip in progress cannot be cancelled. Use Help if you need support.',
  cannot_cancel_now: 'This ride can no longer be cancelled.',
  pickup_outside_service_area: 'Sorry, Lift Me is not available at this pickup point yet.',
  dropoff_outside_service_area: 'Sorry, this destination is outside our service area.',
  missing_personal_details: 'Please complete your personal details.',
  missing_photo: 'Please add your profile photo.',
  missing_vehicle: 'Please add your vehicle details.',
  missing_name: 'Please add your full name.',
  missing_phone: 'Please add your phone number (Personal details).',
  reason_required: 'Please give a reason.',
  application_not_submitted: 'The driver has not submitted their application yet.',
  admin_only: 'Only admins can do this.',
  ride_not_completed: 'This trip is not complete yet.',
  not_your_ride: 'This ride is not yours.',
  already_paid: 'This trip is already paid.',
  maps_unavailable: 'Maps are unavailable right now. Please try again.',
  duplicate_key: 'This already exists.',
  trip_too_long: 'This trip is longer than Lift Me allows. Please choose a closer destination.',
  no_card: 'Please add a card first (Account → Payment), or choose another way to pay.',
  card_not_saved: 'Your card could not be saved. Please try again.',
  card_service_error: 'The card service is not available right now. Please try again.',
  payment_not_changeable: 'This payment can no longer be changed.',
  unpaid_cancellation_fee: 'Please pay your cancellation fee first (see your Home screen), then book again.',
  fee_not_cash: 'A cancellation fee can only be paid by M-Pesa or card.',
  wait_longer: 'Please wait a little longer at the pickup before reporting a no-show.',
  no_fee: 'This ride has no cancellation fee.',
  fee_already_paid: 'This fee is already paid and can no longer be waived.',
  promo_not_found: 'That promo code doesn\'t exist. Check the spelling.',
  promo_expired: 'That promo code has expired.',
  promo_other_country: 'That promo code isn\'t valid in this country.',
  promo_used_up: 'That promo code has been used up.',
  promo_already_used: 'You have already used this promo code.',
  promo_first_ride_only: 'That promo code is only for your first ride.',
  promo_own_code: 'That is your own invite code. Share it with friends instead.',
  referrals_off: 'Invite codes are not running in this country right now.',
  schedule_too_soon: 'Pick a time at least 30 minutes from now.',
  schedule_too_far: 'You can book up to 7 days ahead.',
  too_many_scheduled: 'You already have 3 booked rides. Cancel one to book another.',
  missing_expiry_dates: 'Please add the expiry date for each document (Documents step).',
  document_expired: 'One of your documents has expired. Upload the new one in Account → My documents.',
  expiry_must_be_future: 'The expiry date must be in the future.',
  cannot_set_expiry: 'This document already has an expiry date. Upload the renewed document instead.',
  document_has_no_expiry: 'This document does not have an expiry date.',
  use_application_form: 'Please update your application instead.',
  bad_file: 'That file could not be used. Please try another photo or PDF.',
  balance_due: 'You owe Lift Me more than the limit. Pay your balance to go online (see Earnings).',
  payout_more_than_owed: 'That is more than Lift Me owes this driver.',
  payment_more_than_owed: 'That is more than this driver owes.',
  amount_required: 'Enter an amount.',
  driver_market_required: 'Set the driver\'s city first.',
  not_a_driver: 'This is only for drivers.',
  invalid_phone: 'Enter a valid phone number.',
  phone_country_not_served: 'Lift Me isn\'t available for phone numbers from that country yet.',
  phone_is_login_phone: 'Your login phone is already your contact number.',
  email_address_invalid: 'Enter a valid email address.',
  over_email_send_rate_limit: 'Too many codes were sent. Please wait a few minutes and try again.',
  'only request this after': 'Please wait a minute before asking for another code.',
  email_exists: 'This email is already used by another Lift Me account.',
  'already been registered': 'This email is already used by another Lift Me account.',
};

export function friendlyError(err: unknown): string {
  if (!err) return '';
  const e = err as { message?: string; context?: unknown; code?: string };
  const raw = typeof err === 'string' ? err : e.message ?? String(err);
  if (raw.startsWith('missing_documents:')) return `Please upload: ${raw.split(':')[1].trim()}`;
  if (raw.startsWith('missing_expiry_dates:')) return `Please add the expiry date for: ${raw.split(':')[1].trim()}`;
  if (raw.startsWith('document_expired:')) return `Expired: ${raw.split(':')[1].trim()}. Upload the new one in Account → My documents.`;
  for (const key of Object.keys(MESSAGES)) {
    if (raw.includes(key)) return MESSAGES[key];
  }
  if (raw.includes('vehicles_plate_key')) return 'This number plate is already registered.';
  if (/network|fetch/i.test(raw)) return 'No internet connection. Please check your data and try again.';
  return raw || 'Something went wrong. Please try again.';
}
