export const deduplicateInFlightRequest = (requests, key, execute) => {
  const inFlight = requests.get(key);
  if (inFlight) return inFlight;

  const request = Promise.resolve()
    .then(execute)
    .finally(() => {
      if (requests.get(key) === request) requests.delete(key);
    });

  requests.set(key, request);
  return request;
};
