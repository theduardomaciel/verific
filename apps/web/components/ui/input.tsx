import type * as React from "react";

import { cpfDigits, formatCpf } from "@verific/api/cpf";

import { cn } from "@/lib/utils";
import {
	formatPhone,
	toE164BR,
	toNationalBR,
} from "@/lib/validations/masks/phone";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
	return (
		<input
			type={type}
			data-slot="input"
			className={cn(
				"file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input flex h-9 min-w-0 rounded-md border bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
				"focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
				"aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
				className,
			)}
			{...props}
		/>
	);
}

interface InputWithSuffixProps extends React.InputHTMLAttributes<HTMLInputElement> {
	suffix: string;
	containerClassName?: string;
}

function InputWithSuffix({
	suffix,
	className,
	containerClassName,
	...props
}: InputWithSuffixProps) {
	return (
		<div className={cn("relative flex items-center", containerClassName)}>
			<Input {...props} className={cn("pr-16", className)} />
			<span className="text-muted-foreground pointer-events-none absolute right-3 text-sm leading-none">
				{suffix}
			</span>
		</div>
	);
}

interface PhoneInputProps extends Omit<
	React.ComponentProps<"input">,
	"value" | "onChange"
> {
	/** Canonical stored form: E.164 (`+55...`); display is masked BR national. */
	value?: string;
	onChange?: (value: string) => void;
}

function PhoneInput({ onChange, value, ...props }: PhoneInputProps) {
	// Visual-only mask: typed text is normalized to E.164 on emit.
	const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		onChange?.(toE164BR(e.target.value));
	};

	return (
		<Input
			{...props}
			value={formatPhone(
				toNationalBR(typeof value === "string" ? value : ""),
			)}
			onChange={handleChange}
			maxLength={15} // (99) 99999-9999
			inputMode="tel"
			placeholder="(xx) xxxxx-xxxx"
		/>
	);
}

interface CpfInputProps extends Omit<
	React.ComponentProps<"input">,
	"value" | "onChange"
> {
	/** Forma canônica guardada: 11 dígitos; a exibição é mascarada. */
	value?: string;
	onChange?: (value: string) => void;
}

function CpfInput({ onChange, value, ...props }: CpfInputProps) {
	const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
		onChange?.(cpfDigits(e.target.value));
	};

	return (
		<Input
			{...props}
			value={formatCpf(typeof value === "string" ? value : "")}
			onChange={handleChange}
			maxLength={14} // 000.000.000-00
			inputMode="numeric"
			placeholder="000.000.000-00"
		/>
	);
}

export { Input, PhoneInput, CpfInput, InputWithSuffix };
