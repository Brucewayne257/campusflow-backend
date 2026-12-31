module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'CampusFlow API',
    version: '1.0.0',
    description: 'Event discovery, bookmarking, and registration management backend for VIT Vellore clubs.'
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }
    }
  },
  paths: {
    '/api/auth/register': {
      post: { summary: 'Register a STUDENT or ORGANIZER account', tags: ['Auth'], responses: { 201: { description: 'Created' } } }
    },
    '/api/auth/login': {
      post: { summary: 'Login and receive JWT token', tags: ['Auth'], responses: { 200: { description: 'OK' } } }
    },
    '/api/events': {
      get: { summary: 'Discover published events (search, category, club, upcoming, pagination)', tags: ['Events'], responses: { 200: { description: 'OK' } } },
      post: { summary: 'Create a DRAFT event (Organizer only)', tags: ['Events'], security: [{ bearerAuth: [] }], responses: { 201: { description: 'Created' } } }
    },
    '/api/events/{id}/status': {
      patch: { summary: 'Publish, cancel, or complete an event (Organizer only)', tags: ['Events'], security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } }
    },
    '/api/events/{id}/save': {
      post: { summary: 'Save/bookmark a published event (Student only)', tags: ['Student Actions'], security: [{ bearerAuth: [] }], responses: { 201: { description: 'Saved' } } },
      delete: { summary: 'Remove saved event (Student only)', tags: ['Student Actions'], security: [{ bearerAuth: [] }], responses: { 200: { description: 'Removed' } } }
    },
    '/api/events/{id}/register': {
      post: { summary: 'Register for an event (CONFIRMED or WAITLISTED)', tags: ['Student Actions'], security: [{ bearerAuth: [] }], responses: { 201: { description: 'Registered' } } },
      delete: { summary: 'Cancel registration and auto-promote waitlist', tags: ['Student Actions'], security: [{ bearerAuth: [] }], responses: { 200: { description: 'Cancelled' } } }
    },
    '/api/events/{id}/registrations': {
      get: { summary: 'List or export CSV of participants (Organizer only)', tags: ['Organizer Management'], security: [{ bearerAuth: [] }], responses: { 200: { description: 'OK' } } }
    },
    '/api/events/{id}/registrations/{regId}/check-in': {
      patch: { summary: 'Check in a confirmed participant (Organizer only)', tags: ['Organizer Management'], security: [{ bearerAuth: [] }], responses: { 200: { description: 'Checked in' } } }
    }
  }
};