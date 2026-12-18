import axios from 'axios';

export function getNetworkErrorMessage(error: unknown): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'No internet connection detected.';
  }

  if (axios.isAxiosError(error)) {
    const status = error.response?.status;

    if (status === 401) {
      return 'Your session has expired. Please sign in again.';
    }

    if (status === 403) {
      return 'You do not have permission to access this resource.';
    }

    if (status === 500) {
      return 'The PMS server encountered an initialization or internal error. Please retry.';
    }

    if (status === 502 || status === 503 || status === 504) {
      return 'The server is temporarily unavailable. Please retry.';
    }

    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return 'The server is taking too long to respond.';
    }

    if (!error.response) {
      return 'Unable to connect to the PMS server. Please check the connection and retry.';
    }
  }

  return 'Unable to load data. Please try again.';
}
