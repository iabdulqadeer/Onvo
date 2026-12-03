/**
 * Personal and business profiles. Every customer has a personal profile; they
 * may add one business profile, which compliance reviews before it can hold
 * funds. Apps pick the profile with the `x-profile-id` header (personal when
 * absent).
 */
import type { FastifyRequest } from 'fastify';
import { prisma, type Profile, type User } from '../db.ts';
import { countryName } from '../lib/countries.ts';
import { conflict, forbidden, notFound } from '../lib/errors.ts';
import { hub } from '../realtime/hub.ts';
import { audit, type Actor } from './audit.ts';
import { getSetting } from './settings.ts';

declare module 'fastify' {
  interface FastifyRequest {
    profile?: Profile;
  }
}

export async function ensurePersonalProfile(user: Pick<User, 'id' | 'name'>) {
  return prisma.profile.upsert({
    where: { userId_type: { userId: user.id, type: 'PERSONAL' } },
    create: { userId: user.id, type: 'PERSONAL', name: user.name || 'Personal' },
    update: {},
  });
}

/** The profile a request acts for. Throws if the header names someone else's profile. */
export async function profileOf(req: FastifyRequest): Promise<Profile> {
  if (req.profile) return req.profile;
  const user = req.user!;
  const header = req.headers['x-profile-id'];
  const id = typeof header === 'string' && header.trim() ? header.trim() : null;
  let p: Profile | null;
  if (id) {
    p = await prisma.profile.findFirst({ where: { id, userId: user.id } });
    if (!p) throw notFound('Profile');
  } else {
    p = await ensurePersonalProfile(user);
  }
  req.profile = p;
  return p;
}

/** Business profiles need an approved review before they move money. */
export function assertActive(p: Profile) {
  if (p.status === 'PENDING_REVIEW') throw forbidden('Your business profile is being reviewed. You can use it once it is approved.', 'profile_in_review');
  if (p.status === 'REJECTED') throw forbidden('This business profile was not approved. Contact support.', 'profile_rejected');
}

export function serializeProfile(p: Profile) {
  return {
    id: p.id,
    type: p.type,
    name: p.type === 'BUSINESS' ? (p.businessName ?? p.name) : p.name,
    businessName: p.businessName,
    registrationNumber: p.registrationNumber,
    businessCountry: p.businessCountry,
    businessCountryName: p.businessCountry ? countryName(p.businessCountry) : null,
    businessType: p.businessType,
    website: p.website,
    status: p.status,
    reviewNote: p.reviewNote,
    createdAt: p.createdAt.toISOString(),
  };
}

export async function listProfiles(user: User) {
  await ensurePersonalProfile(user);
  const rows = await prisma.profile.findMany({ where: { userId: user.id }, orderBy: { type: 'asc' } });
  return rows.map(serializeProfile);
}

export interface BusinessInput {
  businessName: string;
  registrationNumber: string;
  businessCountry: string;
  businessType: string;
  website?: string;
}

export async function createBusinessProfile(user: User, input: BusinessInput) {
  if (!(await getSetting('features')).businessProfiles) throw forbidden('Business profiles are not available right now.', 'feature_disabled');
  if (user.kycStatus !== 'LEVEL1' && user.kycStatus !== 'LEVEL2') throw forbidden('Verify your identity before adding a business.', 'kyc_required');
  const existing = await prisma.profile.findUnique({ where: { userId_type: { userId: user.id, type: 'BUSINESS' } } });
  if (existing) throw conflict('You already have a business profile.', 'profile_exists');
  const p = await prisma.profile.create({
    data: {
      userId: user.id,
      type: 'BUSINESS',
      name: input.businessName.trim(),
      businessName: input.businessName.trim(),
      registrationNumber: input.registrationNumber.trim(),
      businessCountry: input.businessCountry.toUpperCase(),
      businessType: input.businessType.trim(),
      website: input.website?.trim() || null,
      status: 'PENDING_REVIEW',
    },
  });
  await audit({ type: 'user', id: user.id, name: 'Customer' }, { category: 'compliance', action: 'business.apply', target: user.email, change: `Business profile "${p.businessName}" sent for review` });
  hub.toStaff('business.updated', { id: p.id });
  return serializeProfile(p);
}

export async function reviewBusinessProfile(actor: Actor, id: string, approve: boolean, note?: string) {
  const p = await prisma.profile.findUnique({ where: { id }, include: { user: true } });
  if (!p || p.type !== 'BUSINESS') throw notFound('Business profile');
  if (p.status !== 'PENDING_REVIEW' && approve === (p.status === 'ACTIVE')) throw conflict('This profile was already decided.');
  const updated = await prisma.profile.update({
    where: { id },
    data: { status: approve ? 'ACTIVE' : 'REJECTED', reviewNote: note?.trim() || null, reviewedAt: new Date() },
  });
  await audit(actor, {
    category: 'compliance',
    action: approve ? 'business.approve' : 'business.reject',
    target: p.user.email,
    change: `${p.businessName}: ${approve ? 'approved' : 'rejected'}${note ? ` (${note})` : ''}`,
  });
  hub.toUser(p.userId, 'profile.updated', serializeProfile(updated));
  hub.toStaff('business.updated', { id });
  return serializeProfile(updated);
}
