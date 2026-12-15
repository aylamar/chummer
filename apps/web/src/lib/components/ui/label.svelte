<script lang="ts">
	import { Label } from 'bits-ui';
	import { cn } from '#lib/utils.ts';

	let { class: className, ...rest }: Label.RootProps = $props();
</script>

<Label.Root class={cn('text-sm leading-none font-medium', className)} {...rest} />
