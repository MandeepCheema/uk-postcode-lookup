# UK Postcode Lookup API

Look up any UK postcode and get district, county, region, country, and GPS coordinates. No API key required.

## Endpoint

```
GET https://uk-postcode-lookup.mandeepcheema.workers.dev/
```

## Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `postcode` | string | yes | UK postcode — spaces are normalised automatically (e.g. `SW1A 1AA` or `SW1A1AA`) |

## Examples

```
GET /?postcode=SW1A1AA
GET /?postcode=EC2A 4NE
GET /?postcode=M1 1AE
```

## Response

```json
{
  "data": {
    "postcode": "SW1A 1AA",
    "district": "City of Westminster",
    "county": null,
    "coordinates": {
      "latitude": 51.501009,
      "longitude": -0.141588
    },
    "region": "London",
    "country": "England"
  },
  "meta": {
    "api": "uk-postcode-lookup",
    "version": "1.0.0",
    "source": "postcodes.io",
    "queried_postcode": "SW1A1AA",
    "canonical_postcode": "SW1A 1AA"
  }
}
```

## Rate Limits

| Plan | Requests/minute |
|------|----------------|
| Free | 10 |
| Basic | 60 |
| Pro | 300 |
| Ultra | 1,000 |

## Data Source

All data is sourced from [postcodes.io](https://postcodes.io/) — a free, open-source UK postcode API built on Office for National Statistics data. No authentication required.

## Health Check

```
GET /health
→ { "status": "ok", "api": "uk-postcode-lookup", "version": "1.0.0" }
```

## Available On

- Live endpoint: `https://uk-postcode-lookup.mandeepcheema.workers.dev`
