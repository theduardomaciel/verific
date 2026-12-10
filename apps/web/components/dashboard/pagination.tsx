"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";

import { cn } from "@/lib/utils";

function pageItems(currentPage: number, totalPages: number) {
	const pages: Array<number | "ellipsis"> = [];

	if (totalPages <= 7) {
		for (let page = 1; page <= totalPages; page += 1) {
			pages.push(page);
		}
		return pages;
	}

	pages.push(1);
	if (currentPage > 4) pages.push("ellipsis");

	for (
		let page = Math.max(2, currentPage - 1);
		page <= Math.min(totalPages - 1, currentPage + 1);
		page += 1
	) {
		pages.push(page);
	}

	if (currentPage < totalPages - 3) pages.push("ellipsis");
	pages.push(totalPages);

	return pages;
}

interface TablePaginationProps {
	currentPage: number;
	totalPages: number;
	onPageChange: (page: number) => void;
	disabled?: boolean;
	className?: string;
}

/**
 * Paginação em memória/estado local: recebe a página atual e devolve a
 * escolhida. Para listas paginadas pela URL, use `DashboardPagination`.
 */
export function TablePagination({
	currentPage,
	totalPages,
	onPageChange,
	disabled = false,
	className,
}: TablePaginationProps) {
	const isFirstPage = currentPage <= 1;
	const isLastPage = currentPage >= totalPages;
	const linkClassName = (inactive: boolean) =>
		disabled || inactive ? "pointer-events-none opacity-50" : "";

	return (
		<Pagination className={cn("justify-center", className)}>
			<PaginationContent>
				<PaginationItem>
					<PaginationPrevious
						href="#"
						aria-disabled={disabled || isFirstPage}
						className={linkClassName(isFirstPage)}
						onClick={(event) => {
							event.preventDefault();
							if (!disabled && !isFirstPage) {
								onPageChange(currentPage - 1);
							}
						}}
					/>
				</PaginationItem>

				{pageItems(currentPage, totalPages).map((page, index) =>
					page === "ellipsis" ? (
						<PaginationItem key={`ellipsis-${index}`}>
							<PaginationEllipsis />
						</PaginationItem>
					) : (
						<PaginationItem key={page}>
							<PaginationLink
								href="#"
								isActive={page === currentPage}
								aria-disabled={disabled}
								className={linkClassName(page === currentPage)}
								onClick={(event) => {
									event.preventDefault();
									if (!disabled && page !== currentPage) {
										onPageChange(page);
									}
								}}
							>
								{page}
							</PaginationLink>
						</PaginationItem>
					),
				)}

				<PaginationItem>
					<PaginationNext
						href="#"
						aria-disabled={disabled || isLastPage}
						className={linkClassName(isLastPage)}
						onClick={(event) => {
							event.preventDefault();
							if (!disabled && !isLastPage) {
								onPageChange(currentPage + 1);
							}
						}}
					/>
				</PaginationItem>
			</PaginationContent>
		</Pagination>
	);
}

interface DashboardPaginationProps {
	currentPage: number;
	totalPages: number;
	prefix: string;
}

export function DashboardPagination({
	currentPage,
	totalPages,
	prefix,
}: DashboardPaginationProps) {
	const router = useRouter();
	const searchParams = useSearchParams();

	const goToPage = useCallback(
		(page: number) => {
			if (page < 1 || page > totalPages) return;

			const params = new URLSearchParams(searchParams.toString());
			params.set("page", page.toString());
			router.push(`/dashboard/${prefix}?${params.toString()}`);
		},
		[prefix, router, searchParams, totalPages],
	);

	return (
		<TablePagination
			currentPage={currentPage}
			totalPages={totalPages}
			onPageChange={goToPage}
		/>
	);
}
