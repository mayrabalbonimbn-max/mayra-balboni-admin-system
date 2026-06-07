export const PORTFOLIO_SESSION_CONTRACT_TYPE = 'PORTFOLIO_SESSION_CONTRACT';
export const PORTFOLIO_SESSION_LEGACY_CONTRACT_TYPE = 'PORTFOLIO_SESSION';
export const PORTFOLIO_SESSION_LEAD_SOURCE = 'portfolio_session_form';

const dataObject = (value: any) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};

const hasPortfolioMarker = (...values: any[]) =>
  values.some((value) => {
    const marker = String(value ?? '').trim().toUpperCase();
    return marker === PORTFOLIO_SESSION_CONTRACT_TYPE || marker === PORTFOLIO_SESSION_LEGACY_CONTRACT_TYPE;
  });

export const isPortfolioSessionQuote = (quote: any) => {
  const leadData = dataObject(quote?.lead?.data);
  const selectedPackageSnapshot = dataObject(quote?.selectedPackageSnapshot);
  const commercialSnapshot = dataObject(quote?.commercialSnapshot);
  const portfolioSessionFormResponse = dataObject(leadData.portfolioSessionFormResponse);

  return (
    quote?.lead?.source === PORTFOLIO_SESSION_LEAD_SOURCE ||
    hasPortfolioMarker(
      quote?.type,
      quote?.contractType,
      quote?.metadata?.contractType,
      leadData.contractType,
      portfolioSessionFormResponse.contractType,
      selectedPackageSnapshot.contractType,
      commercialSnapshot.contractType,
    ) ||
    String(quote?.notes ?? '').includes(PORTFOLIO_SESSION_CONTRACT_TYPE) ||
    String(quote?.notes ?? '').includes(PORTFOLIO_SESSION_LEGACY_CONTRACT_TYPE)
  );
};

export const isPortfolioSessionContract = (contract: any) => {
  const metadata = dataObject(contract?.metadata ?? contract?.data);
  return (
    hasPortfolioMarker(contract?.type, contract?.contractType, metadata.contractType) ||
    isPortfolioSessionQuote(contract?.quote)
  );
};
