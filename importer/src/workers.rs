//! Keep CPU and memory headroom for the running UI; never spawn one importer per part.
pub fn bounded(available: usize) -> usize { available.saturating_sub(1).clamp(1, 4) }
pub fn count() -> usize { bounded(std::thread::available_parallelism().map(usize::from).unwrap_or(1)) }
#[cfg(test)]
mod tests {
    #[test] fn worker_budget_is_bounded_even_on_small_and_large_hosts() {for (cores,expected) in [(0,1),(1,1),(2,1),(4,3),(16,4),(256,4)] {assert_eq!(super::bounded(cores),expected);}}
}
