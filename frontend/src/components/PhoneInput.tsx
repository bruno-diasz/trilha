"use client";

import { useMemo, useState } from "react";

interface CountryOption {
  code: string;
  dial: string;
  flag: string;
  name: string;
  placeholder: string;
  maxDigits: number;
}

const COUNTRIES: CountryOption[] = [
  { code: "BR", dial: "+55", flag: "🇧🇷", name: "Brasil", placeholder: "(11) 99999-9999", maxDigits: 11 },
  { code: "PT", dial: "+351", flag: "🇵🇹", name: "Portugal", placeholder: "912 345 678", maxDigits: 9 },
  { code: "US", dial: "+1", flag: "🇺🇸", name: "EUA / Canadá", placeholder: "(555) 123-4567", maxDigits: 10 },
  { code: "AR", dial: "+54", flag: "🇦🇷", name: "Argentina", placeholder: "11 1234-5678", maxDigits: 11 },
  { code: "UY", dial: "+598", flag: "🇺🇾", name: "Uruguai", placeholder: "91 234 567", maxDigits: 9 },
  { code: "PY", dial: "+595", flag: "🇵🇾", name: "Paraguai", placeholder: "981 123 456", maxDigits: 9 },
  { code: "CL", dial: "+56", flag: "🇨🇱", name: "Chile", placeholder: "9 1234 5678", maxDigits: 9 },
  { code: "ES", dial: "+34", flag: "🇪🇸", name: "Espanha", placeholder: "612 345 678", maxDigits: 9 },
  { code: "GB", dial: "+44", flag: "🇬🇧", name: "Reino Unido", placeholder: "7911 123456", maxDigits: 10 },
  { code: "DE", dial: "+49", flag: "🇩🇪", name: "Alemanha", placeholder: "151 23456789", maxDigits: 11 },
  { code: "FR", dial: "+33", flag: "🇫🇷", name: "França", placeholder: "6 12 34 56 78", maxDigits: 9 },
  { code: "IT", dial: "+39", flag: "🇮🇹", name: "Itália", placeholder: "312 345 6789", maxDigits: 10 },
  { code: "MX", dial: "+52", flag: "🇲🇽", name: "México", placeholder: "55 1234 5678", maxDigits: 10 },
];

function formatLocalNumber(digits: string, countryCode: string): string {
  if (!digits) return "";
  if (countryCode === "BR") {
    if (digits.length <= 2) return `(${digits}`;
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10) {
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
  }
  if (countryCode === "US") {
    if (digits.length <= 3) return `(${digits}`;
    if (digits.length <= 6) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
    return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  }
  if (countryCode === "PT" || countryCode === "ES") {
    return digits.replace(/(\d{3})(?=\d)/g, "$1 ").trim();
  }
  return digits.replace(/(\d{3,4})(?=\d)/g, "$1 ").trim();
}

interface PhoneInputProps {
  value: string;
  onChange: (e164: string) => void;
  required?: boolean;
  disabled?: boolean;
}

export function PhoneInput({ value, onChange, required, disabled }: PhoneInputProps) {
  const [countryCode, setCountryCode] = useState("BR");
  const [localDigits, setLocalDigits] = useState(() => {
    if (!value) return "";
    const matched = COUNTRIES.find((c) => value.startsWith(c.dial));
    if (matched) {
      return value.slice(matched.dial.length).replace(/\D/g, "");
    }
    return value.replace(/\D/g, "");
  });

  const country = useMemo(
    () => COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[0],
    [countryCode]
  );

  const formatted = useMemo(
    () => formatLocalNumber(localDigits, country.code),
    [localDigits, country.code]
  );

  function handleCountryChange(newCode: string) {
    const next = COUNTRIES.find((c) => c.code === newCode) || COUNTRIES[0];
    const trimmed = localDigits.slice(0, next.maxDigits);
    setCountryCode(next.code);
    setLocalDigits(trimmed);
    onChange(trimmed ? `${next.dial}${trimmed}` : "");
  }

  function handleDigitsChange(raw: string) {
    const onlyDigits = raw.replace(/\D/g, "").slice(0, country.maxDigits);
    setLocalDigits(onlyDigits);
    onChange(onlyDigits ? `${country.dial}${onlyDigits}` : "");
  }

  return (
    <div className="flex items-stretch overflow-hidden rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] focus-within:border-[var(--p-accent)]">
      <select
        aria-label="Código do país"
        value={country.code}
        disabled={disabled}
        onChange={(e) => handleCountryChange(e.target.value)}
        className="font-mono-num shrink-0 cursor-pointer border-r border-[var(--p-border)] bg-[var(--p-surface)] pl-2.5 pr-7 text-xs text-white outline-none disabled:opacity-50"
      >
        {COUNTRIES.map((c) => (
          <option key={c.code} value={c.code} className="bg-[#1a1a1a] text-white">
            {c.flag} {c.dial}
          </option>
        ))}
      </select>

      <input
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        required={required}
        disabled={disabled}
        value={formatted}
        onChange={(e) => handleDigitsChange(e.target.value)}
        placeholder={country.placeholder}
        aria-label="Número de telefone"
        className="font-mono-num min-h-[42px] w-full bg-transparent px-3 text-sm text-white placeholder-[#6b6b6b] outline-none disabled:opacity-50"
      />
    </div>
  );
}
